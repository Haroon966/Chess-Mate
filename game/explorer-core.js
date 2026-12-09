/* explorer-core.js - pure helpers for the opening explorer on analyze.html (Lichess masters database) + offline opening names. No DOM.
   UMD: global `ExplorerCore` or require('./explorer-core.js'). Network access lives in ana-ui.js (a fetch passed into createClient).

API
  ExplorerCore.ENDPOINT, TIMEOUT_MS (12 s), DEBOUNCE_MS (300), RETRY_MS (60 s after HTTP 429), MOVES (12)
  ExplorerCore.cacheKey(fen)           position part of a FEN (placement, side, castling, ep): move counters do not change the answer
  ExplorerCore.buildUrl(fen, moves)    GET URL (no custom headers needed: a "simple" CORS request, no preflight)
  ExplorerCore.normalize(json)         Lichess response -> { total, white, draws, black, opening:{eco,name}|null,
                                         moves:[{ uci, san, games, w, d, b (percent, sum 100), avg (rating|null), opening }] } | null
  ExplorerCore.fmtCount(n)             1234567 -> '1.2M', 48210 -> '48K', 950 -> '950'
  ExplorerCore.openingOf(sans)         longest known prefix of the SAN line from the start -> { name, ply } | null  (offline table)
  ExplorerCore.bookMoves(sans, lines)  next SAN moves of the local opening book (arrays of SAN) after `sans` -> [{ san, n }] most common first
  ExplorerCore.createClient(o)         one request at a time, in-memory + session cache, timeout, 429 back-off:
      o = { fetch, storage (sessionStorage-like, optional), now (ms fn), setTimeout, clearTimeout, AbortController (optional) }
      client.get(fen) -> Promise<{ ok:true, data, cached } | { ok:false, reason:'offline'|'ratelimit'|'http'|'timeout'|'bad'|'stale', wait? }>
      A newer get() while one is in flight makes the older answer 'stale' as soon as it lands (only the latest position matters).
*/
(function (root) {
  'use strict';
  const ENDPOINT = 'https://explorer.lichess.ovh/masters';
  const TIMEOUT_MS = 12000, DEBOUNCE_MS = 300, RETRY_MS = 60000, MOVES = 12, SS_PREFIX = 'chessExp:', SS_MAX = 150;

  const cacheKey = (fen) => String(fen || '').trim().split(/\s+/).slice(0, 4).join(' ');
  const buildUrl = (fen, moves) => `${ENDPOINT}?fen=${encodeURIComponent(cacheKey(fen) + ' 0 1')}&moves=${Math.max(1, Math.min(30, moves || MOVES))}`;
  const num = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? Math.round(v) : 0);
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max || 80) : '');

  // percentages that add up to 100 (largest remainder)
  function pct3(w, d, b) {
    const t = w + d + b; if (!t) return [0, 0, 0];
    const raw = [w, d, b].map((x) => x * 100 / t), fl = raw.map(Math.floor);
    let left = 100 - fl.reduce((a, x) => a + x, 0);
    raw.map((x, i) => [x - fl[i], i]).sort((a, z) => z[0] - a[0]).forEach(([, i]) => { if (left > 0) { fl[i]++; left--; } });
    return fl;
  }
  function opening(o) { return o && typeof o === 'object' && str(o.name) ? { eco: str(o.eco, 4), name: str(o.name, 120) } : null; }
  function normalize(j) {
    if (!j || typeof j !== 'object' || !Array.isArray(j.moves)) return null;
    const white = num(j.white), draws = num(j.draws), black = num(j.black);
    const moves = j.moves.filter((m) => m && typeof m === 'object' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(String(m.uci || '')) && str(m.san, 12)).map((m) => {
      const w = num(m.white), d = num(m.draws), b = num(m.black), p = pct3(w, d, b);
      return { uci: m.uci, san: str(m.san, 12), games: w + d + b, w: p[0], d: p[1], b: p[2], avg: num(m.averageRating) || null, opening: opening(m.opening) };
    });
    return { total: white + draws + black, white, draws, black, opening: opening(j.opening), moves };
  }
  function fmtCount(n) {
    n = num(n);
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (n >= 1e4) return Math.round(n / 1e3) + 'K';
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(n);
  }

  // ---- offline opening names (SAN line from the usual start position -> name). Longest matching prefix wins.
  const NAMES = {
    'e4': "King's Pawn Opening", 'e4 e5': "King's Pawn Game", 'e4 e5 Nf3': "King's Knight Opening", 'e4 e5 Nf3 Nc6': "King's Knight Opening: Normal Variation",
    'e4 e5 Nf3 Nc6 Bb5': 'Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5 a6': 'Ruy Lopez: Morphy Defense', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7': 'Ruy Lopez: Closed',
    'e4 e5 Nf3 Nc6 Bb5 Nf6': 'Ruy Lopez: Berlin Defense', 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6': 'Ruy Lopez: Exchange Variation',
    'e4 e5 Nf3 Nc6 Bc4': 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4 Bc5': 'Italian Game: Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4': 'Italian Game: Evans Gambit',
    'e4 e5 Nf3 Nc6 Bc4 Bc5 c3': 'Italian Game: Classical Variation', 'e4 e5 Nf3 Nc6 Bc4 Nf6': 'Italian Game: Two Knights Defense',
    'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5': 'Italian Game: Two Knights Defense, Knight Attack', 'e4 e5 Nf3 Nc6 d4': 'Scotch Game', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4': 'Scotch Game',
    'e4 e5 Nf3 Nc6 Nc3': 'Three Knights Opening', 'e4 e5 Nf3 Nc6 Nc3 Nf6': 'Four Knights Game', 'e4 e5 Nf3 Nc6 c3': 'Ponziani Opening',
    'e4 e5 Nf3 Nf6': 'Petrov Defense', 'e4 e5 Nf3 d6': 'Philidor Defense', 'e4 e5 Nf3 f5': 'Latvian Gambit',
    'e4 e5 f4': "King's Gambit", 'e4 e5 f4 exf4': "King's Gambit Accepted", 'e4 e5 f4 Bc5': "King's Gambit Declined: Classical Variation",
    'e4 e5 Nc3': 'Vienna Game', 'e4 e5 Bc4': "Bishop's Opening", 'e4 e5 d4': 'Center Game', 'e4 e5 d4 exd4 c3': 'Danish Gambit',
    'e4 c5': 'Sicilian Defense', 'e4 c5 Nf3': 'Sicilian Defense', 'e4 c5 Nf3 d6': 'Sicilian Defense: Modern Variations', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3': 'Sicilian Defense: Open',
    'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6': 'Sicilian Defense: Najdorf Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6': 'Sicilian Defense: Dragon Variation',
    'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6': 'Sicilian Defense: Classical Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6': 'Sicilian Defense: Scheveningen Variation',
    'e4 c5 Nf3 Nc6': 'Sicilian Defense: Old Sicilian', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5': 'Sicilian Defense: Lasker-Pelikan Variation',
    'e4 c5 Nf3 Nc6 Bb5': 'Sicilian Defense: Rossolimo Variation', 'e4 c5 Nf3 e6': 'Sicilian Defense: French Variation', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7': 'Sicilian Defense: Taimanov Variation',
    'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6': 'Sicilian Defense: Kan Variation', 'e4 c5 Nc3': 'Sicilian Defense: Closed', 'e4 c5 c3': 'Sicilian Defense: Alapin Variation',
    'e4 c5 d4 cxd4 c3': 'Sicilian Defense: Smith-Morra Gambit', 'e4 c5 f4': 'Sicilian Defense: McDonnell Attack',
    'e4 e6': 'French Defense', 'e4 e6 d4 d5 e5': 'French Defense: Advance Variation', 'e4 e6 d4 d5 Nc3 Bb4': 'French Defense: Winawer Variation',
    'e4 e6 d4 d5 Nc3 Nf6': 'French Defense: Classical Variation', 'e4 e6 d4 d5 Nc3 dxe4': 'French Defense: Rubinstein Variation',
    'e4 e6 d4 d5 Nd2': 'French Defense: Tarrasch Variation', 'e4 e6 d4 d5 exd5': 'French Defense: Exchange Variation',
    'e4 c6': 'Caro-Kann Defense', 'e4 c6 d4 d5 e5': 'Caro-Kann Defense: Advance Variation', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5': 'Caro-Kann Defense: Classical Variation',
    'e4 c6 d4 d5 exd5 cxd5': 'Caro-Kann Defense: Exchange Variation', 'e4 c6 d4 d5 exd5 cxd5 c4': 'Caro-Kann Defense: Panov Attack', 'e4 c6 Nc3 d5 Nf3': 'Caro-Kann Defense: Two Knights Attack',
    'e4 d5': 'Scandinavian Defense', 'e4 d5 exd5 Qxd5': 'Scandinavian Defense: Main Line', 'e4 d5 exd5 Nf6': 'Scandinavian Defense: Modern Variation',
    'e4 d6': 'Pirc Defense', 'e4 d6 d4 Nf6 Nc3 g6': 'Pirc Defense: Classical Variation', 'e4 g6': 'Modern Defense', 'e4 Nf6': 'Alekhine Defense',
    'e4 Nc6': 'Nimzowitsch Defense', 'e4 b6': 'Owen Defense', 'e4 a6': 'St. George Defense',
    'd4': "Queen's Pawn Opening", 'd4 d5': "Queen's Pawn Game", 'd4 d5 c4': "Queen's Gambit", 'd4 d5 c4 e6': "Queen's Gambit Declined",
    'd4 d5 c4 e6 Nc3 Nf6 Bg5': "Queen's Gambit Declined: Orthodox Defense", 'd4 d5 c4 dxc4': "Queen's Gambit Accepted", 'd4 d5 c4 c6': 'Slav Defense',
    'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6': 'Semi-Slav Defense', 'd4 d5 c4 Nc6': "Queen's Gambit Declined: Chigorin Defense", 'd4 d5 c4 e5': "Queen's Gambit Declined: Albin Countergambit",
    'd4 d5 c4 c5': "Queen's Gambit Declined: Symmetrical Defense", 'd4 d5 Bf4': 'London System', 'd4 Nf6 Bf4': 'London System', 'd4 d5 Nf3 Nf6 Bf4': 'London System',
    'd4 d5 Bg5': 'Trompowsky Attack', 'd4 Nf6 Bg5': 'Trompowsky Attack', 'd4 d5 e3': "Queen's Pawn Game: Colle System", 'd4 d5 Nf3 Nf6 e3': "Queen's Pawn Game: Colle System",
    'd4 Nf6': 'Indian Defense', 'd4 Nf6 c4': 'Indian Defense', 'd4 Nf6 c4 g6': "Indian Defense: King's Indian", 'd4 Nf6 c4 g6 Nc3 Bg7': "King's Indian Defense",
    'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6': "King's Indian Defense: Normal Variation", 'd4 Nf6 c4 g6 Nc3 d5': 'Grünfeld Defense', 'd4 Nf6 c4 e6': 'Indian Defense: East Indian',
    'd4 Nf6 c4 e6 Nc3 Bb4': 'Nimzo-Indian Defense', 'd4 Nf6 c4 e6 Nf3 b6': "Queen's Indian Defense", 'd4 Nf6 c4 e6 Nf3 Bb4': 'Bogo-Indian Defense',
    'd4 Nf6 c4 e6 g3': 'Catalan Opening', 'd4 Nf6 c4 e6 g3 d5': 'Catalan Opening', 'd4 Nf6 c4 c5': 'Benoni Defense', 'd4 Nf6 c4 c5 d5 e6': 'Benoni Defense: Modern Variation',
    'd4 Nf6 c4 c5 d5 b5': 'Benko Gambit', 'd4 Nf6 c4 e5': 'Budapest Gambit', 'd4 Nf6 c4 d6': 'Old Indian Defense',
    'd4 f5': 'Dutch Defense', 'd4 e6': 'Horwitz Defense', 'd4 g6': 'Modern Defense', 'd4 d6': 'Rat Defense', 'd4 c5': 'Benoni Defense: Old Benoni',
    'c4': 'English Opening', 'c4 e5': "English Opening: King's English Variation", 'c4 c5': 'English Opening: Symmetrical Variation', 'c4 Nf6': 'English Opening: Anglo-Indian Defense',
    'c4 e6': 'English Opening: Agincourt Defense', 'c4 c6': 'English Opening: Caro-Kann Defensive System',
    'Nf3': 'Zukertort Opening', 'Nf3 d5': 'Zukertort Opening', 'Nf3 d5 c4': 'Réti Opening', 'Nf3 Nf6': 'Zukertort Opening', 'Nf3 d5 g3': "King's Indian Attack",
    'g3': 'Hungarian Opening', 'b3': 'Nimzo-Larsen Attack', 'f4': 'Bird Opening', 'Nc3': 'Van Geet Opening', 'b4': 'Polish Opening', 'e3': "Van 't Kruijs Opening",
    'd3': 'Mieses Opening', 'a3': "Anderssen's Opening", 'g4': 'Grob Opening', 'h3': 'Clemenz Opening', 'c3': 'Saragossa Opening', 'Nh3': 'Amar Opening',
    'a4': 'Ware Opening', 'f3': 'Barnes Opening', 'h4': 'Kádas Opening', 'Na3': 'Durkin Opening',
  };
  const clean = (s) => String(s || '').replace(/[+#!?]+$/g, '');
  function openingOf(sans) {
    const L = (sans || []).map(clean);
    for (let n = Math.min(L.length, 16); n > 0; n--) { const k = L.slice(0, n).join(' '); if (NAMES[k]) return { name: NAMES[k], ply: n }; }
    return null;
  }
  function bookMoves(sans, lines) {
    const L = (sans || []).map(clean), cnt = new Map();
    (lines || []).forEach((ln) => {
      if (!Array.isArray(ln) || ln.length <= L.length) return;
      for (let i = 0; i < L.length; i++) if (clean(ln[i]) !== L[i]) return;
      const s = clean(ln[L.length]); cnt.set(s, (cnt.get(s) || 0) + 1);
    });
    // a named continuation that is not in the book lines still counts once (e.g. 1. b3)
    Object.keys(NAMES).forEach((k) => { const t = k.split(' '); if (t.length === L.length + 1 && t.slice(0, L.length).join(' ') === L.join(' ') && !cnt.has(t[L.length])) cnt.set(t[L.length], 0.5); });
    return [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([san, n]) => ({ san, n }));
  }

  function createClient(o) {
    const F = o.fetch, ST = o.storage || null, now = o.now || (() => Date.now()), sto = o.setTimeout || setTimeout, cto = o.clearTimeout || clearTimeout;
    const mem = new Map(); let blockedUntil = 0, seq = 0, busy = null;
    const ssGet = (k) => { try { const v = ST && ST.getItem(SS_PREFIX + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
    const ssSet = (k, v) => {
      if (!ST) return;
      try { ST.setItem(SS_PREFIX + k, JSON.stringify(v)); } catch (e) {
        try { const ks = []; for (let i = 0; i < ST.length; i++) { const x = ST.key(i); if (x && x.indexOf(SS_PREFIX) === 0) ks.push(x); } ks.slice(0, Math.max(1, ks.length - SS_MAX / 2)).forEach((x) => ST.removeItem(x)); ST.setItem(SS_PREFIX + k, JSON.stringify(v)); } catch (e2) {}
      }
    };
    function cached(fen) { const k = cacheKey(fen); if (mem.has(k)) return mem.get(k); const v = ssGet(k); if (v) mem.set(k, v); return v || null; }
    function get(fen) {
      const k = cacheKey(fen), id = ++seq, hit = cached(fen);
      if (hit) return Promise.resolve({ ok: true, data: hit, cached: true });
      if (now() < blockedUntil) return Promise.resolve({ ok: false, reason: 'ratelimit', wait: blockedUntil - now() });
      if (!F) return Promise.resolve({ ok: false, reason: 'offline' });
      const run = () => {
        if (id !== seq) return Promise.resolve({ ok: false, reason: 'stale' }); // a newer position was asked for while we waited
        const hit2 = cached(fen); if (hit2) return Promise.resolve({ ok: true, data: hit2, cached: true });
        let ctl = null; try { ctl = o.AbortController ? new o.AbortController() : null; } catch (e) { ctl = null; }
        let timer = 0;
        const timeout = new Promise((res) => { timer = sto(() => { try { if (ctl) ctl.abort(); } catch (e) {} res({ ok: false, reason: 'timeout' }); }, TIMEOUT_MS); });
        const req = Promise.resolve().then(() => F(buildUrl(fen), ctl ? { signal: ctl.signal } : undefined)).then((r) => {
          if (!r) return { ok: false, reason: 'offline' };
          if (r.status === 429) { blockedUntil = now() + RETRY_MS; return { ok: false, reason: 'ratelimit', wait: RETRY_MS }; }
          if (!r.ok) return { ok: false, reason: 'http', status: r.status };
          return r.json().then((j) => { const d = normalize(j); if (!d) return { ok: false, reason: 'bad' }; mem.set(k, d); ssSet(k, d); return { ok: true, data: d, cached: false }; }, () => ({ ok: false, reason: 'bad' }));
        }, () => ({ ok: false, reason: 'offline' }));
        return Promise.race([req, timeout]).then((r) => { cto(timer); return r; });
      };
      // one request at a time: wait for the one in flight (its result is cached for whoever needs it)
      const p = (busy || Promise.resolve()).then(run, run).then((r) => (id !== seq && r.ok === false && r.reason !== 'ratelimit' ? { ok: false, reason: 'stale' } : r));
      busy = p.then(() => null, () => null);
      return p;
    }
    return { get, cached, blockedUntil: () => blockedUntil, clear: () => mem.clear() };
  }

  const api = { ENDPOINT, TIMEOUT_MS, DEBOUNCE_MS, RETRY_MS, MOVES, cacheKey, buildUrl, normalize, fmtCount, openingOf, bookMoves, createClient, NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ExplorerCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
