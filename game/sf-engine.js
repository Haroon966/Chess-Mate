/* sf-engine.js - Stockfish (WASM, single-threaded "lite" build in ./sf/) behind the SAME result shape as Bot.evaluate, for Analyze and
   the post-game review ONLY (bots keep the in-repo engine). GPLv3 engine, see NOTICE.md and sf/COPYING.txt.
   UMD: global `SfEngine` or require('./sf-engine.js') (node: pure helpers only, no Worker).

   Result shape (same as Bot.evaluate): { move:{from,to,promo?,flag?}|null, score (cp, side-to-move view), mate (null | signed moves, STM view),
     depth, pv:[move], alts:[{move,score,mate,pv}] (alts[0] is the best line), engine:'stockfish' }

   SfEngine.enabled()         user preference ('chessEngine' !== 'builtin') AND usable here (Worker + WebAssembly, not file://, not failed before)
   SfEngine.setEnabled(bool)  store the preference
   SfEngine.status()          'stockfish' | 'builtin' | 'loading'  (what the next search will use)
   SfEngine.evaluate(state, {depth,time,multipv,session}) -> Promise<result|null>   null = Stockfish unavailable (caller falls back)
   SfEngine.ask(msg)          app.js-style message {type:'deep',state,depth,time,multipv} -> Promise<{deep}|{cancelled:true}|null (use built-in)>
   SfEngine.run(opts)         ReviewPool.run-compatible ({states,indices,time,depth,multipv,onProgress,workers}) -> {promise,cancel};
                              falls back to ReviewPool.run (built-in engine) when Stockfish cannot start
   SfEngine.cancel()          stop every running search (pending evaluate() calls resolve {cancelled:true})
   SfEngine.onChange(fn)      called when the engine status changes (failure, toggle)
   Pure helpers (tested in node): parseInfo, parseBest, buildResult, uciToMove, stateFen, scoreOf, MATE */
(function (root) {
  'use strict';
  const MATE = 99000;                       // same convention as bot.js: mate in n (STM view) = +-(MATE - (2n - 1))
  const PREF_KEY = 'chessEngine';
  const LOAD_TIMEOUT = 20000;               // ms for the wasm to boot (uciok); after that we fall back
  const FILE = 'sf/stockfish-19-lite-single.js';

  const getChess = () => (typeof Chess !== 'undefined' ? Chess : (root.Chess || (typeof require === 'function' ? require('./engine.js') : null))); // eslint-disable-line no-undef

  // ------------------------------------------------------------------ pure helpers
  const sq = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
  // UCI move text -> engine move object ('e2e4', 'e7e8q'); matched against the legal list of `state` so flags (castle/ep/double) are right. null if illegal.
  function uciToMove(u, state) {
    if (!u || u.length < 4 || u === '(none)' || u === '0000') return null;
    const Ch = getChess(), from = sq(u.slice(0, 2)), to = sq(u.slice(2, 4)), promo = u[4] ? u[4].toUpperCase() : undefined;
    if (!(from >= 0 && from < 64 && to >= 0 && to < 64)) return null;
    if (state) { const m = Ch.legal(state).find((x) => x.from === from && x.to === to && (x.promo || undefined) === promo); return m || null; }
    return promo ? { from, to, promo } : { from, to };
  }
  const stateFen = (state) => getChess().toFEN(state, 1);
  // UCI score (stm view) -> { score, mate } with bot.js conventions (mate: signed moves, score: +-(MATE-(2n-1)))
  function scoreOf(kind, v) {
    v = +v;
    if (kind === 'mate') { if (v === 0) return { score: -MATE, mate: 0 }; const n = Math.abs(v), s = MATE - (2 * n - 1); return v > 0 ? { score: s, mate: n } : { score: -s, mate: -n }; }
    return { score: Math.round(v), mate: null };
  }
  // 'info depth 14 seldepth 20 multipv 2 score cp 35 nodes .. pv e2e4 e7e5' -> {depth,multipv,kind,value,bound,pv:[uci]} | null (not a scored info line)
  function parseInfo(line) {
    if (typeof line !== 'string' || line.indexOf('info ') !== 0) return null;
    const t = line.trim().split(/\s+/), o = { depth: 0, multipv: 1, kind: null, value: 0, bound: null, pv: [] };
    for (let i = 1; i < t.length; i++) {
      const k = t[i];
      if (k === 'depth') o.depth = +t[++i] || 0;
      else if (k === 'multipv') o.multipv = +t[++i] || 1;
      else if (k === 'score') { o.kind = t[++i]; o.value = +t[++i]; if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') o.bound = t[++i]; }
      else if (k === 'pv') { o.pv = t.slice(i + 1); break; }
    }
    return o.kind === 'cp' || o.kind === 'mate' ? o : null;
  }
  const parseBest = (line) => { const m = /^bestmove\s+(\S+)/.exec(line || ''); return m ? m[1] : null; };
  // PV of uci strings -> engine moves, stopping at the first illegal one
  function pvMoves(state, pv) {
    const Ch = getChess(), out = []; let s = state;
    for (const u of pv || []) { const m = uciToMove(u, s); if (!m) break; out.push(m); s = Ch.apply(s, m); }
    return out;
  }
  // collected lines {multipv -> info} + final best uci -> Bot.evaluate-shaped result
  function buildResult(state, lines, bestUci) {
    const rows = Object.keys(lines).map(Number).sort((a, b) => a - b).map((k) => lines[k]), alts = [];
    for (const l of rows) {
      const pv = pvMoves(state, l.pv); if (!pv.length) continue;
      const sc = scoreOf(l.kind, l.value);
      alts.push({ move: pv[0], score: sc.score, mate: sc.mate, pv });
    }
    const bm = bestUci ? uciToMove(bestUci, state) : null;
    if (bm && alts.length && !(alts[0].move.from === bm.from && alts[0].move.to === bm.to && alts[0].move.promo === bm.promo)) { // bestmove differs from line 1 (rare, e.g. after a stop): put it first
      const i = alts.findIndex((a) => a.move.from === bm.from && a.move.to === bm.to && a.move.promo === bm.promo);
      if (i > 0) alts.unshift(alts.splice(i, 1)[0]);
    }
    if (!alts.length && bm) alts.push({ move: bm, score: 0, mate: null, pv: [bm] });
    const top = alts[0], depth = rows.reduce((d, l) => Math.max(d, l.depth), 0);
    if (!top) return { move: null, score: 0, mate: null, depth, pv: [], alts: [], engine: 'stockfish' };
    return { move: top.move, score: top.score, mate: top.mate, depth, pv: top.pv, alts, engine: 'stockfish' };
  }
  // positions the engine must not be asked about (no legal move / dead draws): same answers as bot.js
  function terminal(state) {
    const Ch = getChess();
    if (!Ch.sound(state)) return { move: null, score: 0, depth: 0, mate: null, pv: [], alts: [], engine: 'stockfish' }; // a king could be taken: Stockfish must not see it
    if (!Ch.legal(state).length) { const mated = Ch.inCheck(state); return { move: null, score: mated ? -MATE : 0, depth: 0, mate: mated ? 0 : null, pv: [], alts: [], engine: 'stockfish' }; }
    if (Ch.insufficient(state.board) || (state.half || 0) >= 100) return { move: null, score: 0, depth: 0, mate: null, pv: [], alts: [], engine: 'stockfish' };
    return null;
  }

  // ------------------------------------------------------------------ preference / availability
  let failed = false, failReason = '';
  const listeners = [];
  const fire = () => listeners.slice().forEach((f) => { try { f(); } catch (e) {} });
  const store = { get() { try { return root.localStorage.getItem(PREF_KEY); } catch (e) { return null; } }, set(v) { try { root.localStorage.setItem(PREF_KEY, v); } catch (e) {} } };
  function supported() {
    try {
      if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined' || !root.location) return false;
      return root.location.protocol === 'http:' || root.location.protocol === 'https:'; // file:// cannot load a Worker / wasm from disk
    } catch (e) { return false; }
  }
  const wanted = () => store.get() !== 'builtin';
  const enabled = () => wanted() && !failed && supported();
  function setEnabled(on) { store.set(on ? 'stockfish' : 'builtin'); fire(); }
  let booted = false;
  const status = () => (!enabled() ? 'builtin' : booted ? 'stockfish' : 'loading');
  function fail(reason) { if (failed) return; failed = true; failReason = String(reason || 'failed'); pool.forEach((s) => s.kill('failed')); pool.length = 0; fire(); }

  // ------------------------------------------------------------------ one Stockfish worker, searches strictly one at a time
  function workerUrl() { return new URL(FILE, (root.document && root.document.baseURI) || root.location.href).href; }
  class Session {
    constructor() {
      this.w = null; this.ready = null; this.cur = null; this.q = Promise.resolve(); this.mpv = 1; this.dead = false;
    }
    boot() {
      if (this.ready) return this.ready;
      this.ready = new Promise((res, rej) => {
        let w, to;
        const ok = () => { clearTimeout(to); booted = true; fire(); res(); };
        try { w = this.w = new Worker(workerUrl()); } catch (e) { return rej(e); }
        to = setTimeout(() => { rej(new Error('Stockfish load timeout')); }, LOAD_TIMEOUT);
        let stage = 0;
        w.onerror = (e) => { clearTimeout(to); rej(new Error((e && e.message) || 'worker error')); };
        w.onmessage = (e) => {
          const line = typeof e.data === 'string' ? e.data : '';
          if (stage === 0 && line === 'uciok') { stage = 1; w.postMessage('setoption name Hash value 16'); w.postMessage('isready'); return; }
          if (stage === 1 && line === 'readyok') { stage = 2; w.onmessage = (ev) => this.onLine(typeof ev.data === 'string' ? ev.data : ''); ok(); }
        };
        w.postMessage('uci');
      });
      this.ready.catch(() => {});
      return this.ready;
    }
    onLine(line) {
      const c = this.cur; if (!c) return;
      if (line === 'readyok' && c.phase === 'sync') { c.phase = 'go'; this.w.postMessage('position fen ' + c.fen); this.w.postMessage(c.go); return; }
      if (line.indexOf('info ') === 0) { const i = parseInfo(line); if (i && !i.bound && i.pv.length) { const o = c.lines[i.multipv]; if (!o || i.depth >= o.depth) c.lines[i.multipv] = i; } return; }
      const b = parseBest(line); if (b !== null || line.indexOf('bestmove') === 0) { this.cur = null; c.done(b); }
    }
    // -> Promise<result | {cancelled:true}>; rejects when Stockfish itself is broken
    search(state, o) {
      const run = () => this.boot().then(() => new Promise((res, rej) => {
        if (this.dead) return res({ cancelled: true });
        const mpv = Math.max(1, Math.min(o.multipv || 1, 5)), depth = Math.max(1, Math.min(o.depth || 14, 30)), time = Math.max(50, o.time || 1500);
        const c = { fen: stateFen(state), lines: {}, phase: 'sync', stopped: false,
          go: `go depth ${depth} movetime ${Math.round(time)}`,
          done: (best) => { if (c.stopped && !Object.keys(c.lines).length) res({ cancelled: true }); else res(buildResult(state, c.lines, best)); } };
        c.fail = rej; this.cur = c;
        // hard guard: a search that never answers (hung worker) -> treat Stockfish as broken
        c.guard = setTimeout(() => { if (this.cur === c) { this.cur = null; rej(new Error('Stockfish search timeout')); } }, time + 8000);
        const done = c.done; c.done = (b) => { clearTimeout(c.guard); done(b); };
        if (mpv !== this.mpv) { this.mpv = mpv; this.w.postMessage('setoption name MultiPV value ' + mpv); }
        this.w.postMessage('ucinewgame'); this.w.postMessage('isready');
      }));
      const p = this.q.then(run, run); this.q = p.catch(() => {}); return p;
    }
    stop() { const c = this.cur; if (c && this.w) { c.stopped = true; try { this.w.postMessage('stop'); } catch (e) {} } }
    kill(why) { this.dead = true; const c = this.cur; this.cur = null; if (c) { clearTimeout(c.guard); c.fail(new Error(why || 'killed')); } try { this.w && this.w.terminate(); } catch (e) {} this.w = null; }
  }
  const pool = [];
  function session(i) { while (pool.length <= i) pool.push(new Session()); return pool[i]; }

  function evaluate(state, o) {
    o = o || {};
    const t = terminal(state); if (t) return Promise.resolve(t);
    if (!enabled()) return Promise.resolve(null);
    const s = session(o.session || 0);
    return s.search(state, o).catch((e) => { fail(e && e.message); return null; });
  }
  function cancel() { pool.forEach((s) => s.stop()); }
  // app.js message: {type:'deep', state, depth, time, multipv}. built-in depths are small (8/12/16): Stockfish gets +2 (Normal = depth 14)
  function ask(msg) {
    if (!msg || msg.type !== 'deep' || !enabled()) return Promise.resolve(null);
    return evaluate(msg.state, { depth: Math.min(24, (msg.depth || 12) + 2), time: msg.time || 2000, multipv: msg.multipv || 3, session: 0 })
      .then((r) => (r === null ? null : r.cancelled ? { cancelled: true } : { deep: r }));
  }

  // ReviewPool.run-compatible batch run over many positions
  function run(o) {
    const states = o.states, idx = Array.isArray(o.indices) ? o.indices : states.map((_, i) => i), total = idx.length, results = new Array(total);
    const builtin = () => (root.ReviewPool || require('./review-pool.js')).run(Object.assign({}, o, { depth: Math.min(o.depth || 5, 6) })); // Stockfish-sized depths mean nothing to the built-in engine
    if (!total || !enabled()) return builtin();
    let done = 0, next = 0, cancelled = false, finished = false, resolve;
    const promise = new Promise((r) => { resolve = r; });
    const hc = (root.navigator && root.navigator.hardwareConcurrency) || 2, nw = Math.max(1, Math.min(o.workers || Math.min(hc - 1, 3), total));
    let fb = null;
    const finish = (v) => { if (finished) return; finished = true; resolve(v); };
    const cancelRun = () => { if (fb) return fb.cancel(); cancelled = true; cancel(); finish({ cancelled: true, results: results.slice() }); };
    const prog = () => { if (o.onProgress) try { o.onProgress(done / total); } catch (e) {} };
    const lane = (k) => {
      const step = () => {
        if (cancelled || finished || fb) return;
        if (next >= total) return;
        const n = next++;
        evaluate(states[idx[n]], { depth: o.depth || 12, time: o.time || 1000, multipv: o.multipv || 1, session: k }).then((r) => {
          if (cancelled || finished || fb) return;
          if (r === null) { // Stockfish died: redo the whole job with the built-in engine
            fb = builtin(); fb.promise.then(finish); return;
          }
          if (r.cancelled) return;
          results[n] = r; done++; prog();
          if (done >= total) finish(results); else step();
        });
      };
      step();
    };
    for (let k = 0; k < nw; k++) lane(k);
    return { promise, cancel: cancelRun };
  }

  const api = { enabled, setEnabled, status, evaluate, ask, run, cancel, onChange: (f) => listeners.push(f), failReason: () => failReason, supported,
    parseInfo, parseBest, buildResult, uciToMove, stateFen, scoreOf, terminal, MATE, FILE, PREF_KEY,
    _test: { fail, reset() { failed = false; failReason = ''; booted = false; pool.forEach((s) => s.kill('reset')); pool.length = 0; } } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SfEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
