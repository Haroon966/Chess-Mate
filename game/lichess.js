/* lichess.js - Lichess public API client + game normalisation (pure, no DOM). Mirrors chesscom.js.
   UMD: global `Lichess` (browser; needs chesscom.js loaded before use) or require('./lichess.js') (node).
   Not affiliated with Lichess. Requests go straight from the browser to lichess.org (CORS *, checked 2026-12-08).
   The only request header is Accept (CORS-safelisted), so there is no preflight.
   normalizeUsername(input)              -> {ok:true, username (lower-case)} | {ok:false, error}; accepts '@X', lichess.org/@/X URLs
   createClient({fetch, timeoutMs=15000, maxRetries=2, sleep(ms), now(), isOnline()}) -> client:
     listGames(user, {max=30, since, until, fresh}?) -> Promise<{ok:true, games:[normalizeGame...] newest first, more, nextUntil} | Err>
                                            more = a full page came back (there may be older games); nextUntil = oldest lastMoveAt - 1
     getProfile(user, {fresh}?)          -> Promise<{ok:true, profile:normalizeProfile(...)} | Err>   (cached 10 min)
     getGamePgn(id, {fresh}?)            -> Promise<{ok:true, id, pgn} | Err>   one game, /game/export/<id>
     cancel()                            abort the request in flight and drop the queue (those resolve Err kind 'cancelled')
     Serial queue, retries 5xx (1s,2s,4s; cap 10s), per-attempt timeout, memory cache. A 429 is NOT retried: Lichess asks
     clients to wait a full minute, so the client answers 'rate_limited' at once and refuses new requests for 60 s. Never throws.
     Err = {ok:false, kind:'bad_username'|'not_found'|'offline'|'blocked'|'rate_limited'|'timeout'|'server'|'bad_data'|'cancelled', error, status?}
   normalizeGame(raw, username?)         -> same shape as ChessCom.normalizeGame (id 'li_<id>', src 'lichess')
   toHistoryRecord(n)                    -> Store.history record (mode:'import'), same as ChessCom.toHistoryRecord
   normalizeProfile(raw, user?)          -> {username, display, avatar:null, title, name, joined, lastOnline, disabled,
                                            ratings:{bullet, blitz, rapid, classical, correspondence, puzzle} (null when unplayed)}
   parseNdjson(text) -> [objects] (bad lines skipped) / parseGameUrl(text) -> {site:'lichess', id, color:'w'|'b'|null} | null
   tcText(raw) -> '3+2' | '1 day' | null / timeClass(speed) -> 'bullet'|'blitz'|'rapid'|'daily'|null / reasonText(status, winner, you) */
(function (root) {
  'use strict';
  const NODE = typeof require === 'function' && typeof module !== 'undefined';
  const CC = NODE ? require('./chesscom.js') : { get cleanPgn() { return root.ChessCom.cleanPgn; } };
  const BASE = 'https://lichess.org';
  const str = (v) => (v == null ? '' : String(v));
  const num = (v) => { const n = typeof v === 'number' ? v : parseInt(v, 10); return Number.isFinite(n) ? n : null; };
  const SIDE = { w: 'White', b: 'Black' };
  const VARIANTS = { chess960: 'Chess960', crazyhouse: 'Crazyhouse', antichess: 'Antichess', atomic: 'Atomic', horde: 'Horde', kingOfTheHill: 'King of the Hill',
    racingKings: 'Racing Kings', threeCheck: 'Three-check' };
  const SPEED = { ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'rapid', correspondence: 'daily' };
  const HOW = { mate: ' by checkmate', resign: ' by resignation', outoftime: ' on time', timeout: ' — opponent left the game', cheat: ' — cheat detected',
    variantEnd: ' — variant ending', noStart: ' — opponent did not move' };
  const DRAWS = { draw: 'Draw', stalemate: 'Draw by stalemate', insufficientMaterialClaim: 'Draw by insufficient material', outoftime: 'Draw — timeout vs insufficient material' };
  const NO_RESULT = new Set(['created', 'started', 'aborted', 'unknownFinish']);

  function normalizeUsername(input) {
    let s = str(input).trim();
    if (!s) return { ok: false, error: 'Enter a Lichess username' };
    const m = /lichess\.org\/@\/([^/?#\s]+)/i.exec(s);
    if (m) s = m[1]; else if (/^(?:https?:\/\/|www\.)|lichess\.org/i.test(s)) return { ok: false, error: 'That link is not a Lichess profile' };
    s = s.replace(/^@+/, '').replace(/\/+$/, '').trim();
    try { s = decodeURIComponent(s); } catch (e) { /* keep */ }
    s = s.toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{0,28}[a-z0-9]$/.test(s)) return { ok: false, error: 'That doesn\'t look like a Lichess username (2-30 letters, digits, _ or -)' };
    return { ok: true, username: s };
  }

  function parseNdjson(text) {
    const out = [];
    for (const l of str(text).split(/\r?\n/)) {
      const t = l.trim(); if (!t) continue;
      try { const o = JSON.parse(t); if (o && typeof o === 'object' && !Array.isArray(o)) out.push(o); } catch (e) { /* skip a bad or cut-off line */ }
    }
    return out;
  }

  const timeClass = (speed) => SPEED[str(speed)] || null;

  // {clock:{initial:180, increment:2}} -> '3+2'; {daysPerTurn:3} -> '3 days'; 15 s -> '15s+0'
  function tcText(raw) {
    raw = raw || {};
    const d = num(raw.daysPerTurn);
    if (d && d > 0) return d + (d === 1 ? ' day' : ' days');
    const c = raw.clock && typeof raw.clock === 'object' ? raw.clock : null;
    if (!c) return null;
    const base = num(c.initial), inc = num(c.increment) || 0;
    if (base == null || base < 0 || (base === 0 && !inc)) return null;
    return (base < 60 ? base + 's' : String(Math.round(base / 60 * 100) / 100)) + '+' + inc;
  }
  const timeControl = (raw) => { const d = num(raw.daysPerTurn); if (d && d > 0) return '1/' + d * 86400; const c = raw.clock; return c && num(c.initial) != null ? num(c.initial) + '+' + (num(c.increment) || 0) : null; };

  function reasonText(status, winner, you) {
    status = str(status);
    if (status === 'aborted') return 'Game aborted';
    if (!winner) return NO_RESULT.has(status) ? null : DRAWS[status] || 'Draw';
    const won = you ? you === winner : null;
    return (won === null ? SIDE[winner] + ' won' : won ? 'Won' : 'Lost') + (HOW[status] || '');
  }

  function player(p) {
    p = p && typeof p === 'object' ? p : {};
    const u = p.user && typeof p.user === 'object' ? p.user : null;
    const ai = num(p.aiLevel);
    const name = u ? str(u.name).slice(0, 40) || '?' : ai ? 'Stockfish level ' + ai : '?';
    return { name, id: u ? str(u.id || u.name).toLowerCase() : '', rating: ai ? null : num(p.rating), result: null, ai: !!ai,
      title: u && /^[A-Z]{1,4}$/.test(str(u.title)) ? u.title : null };
  }

  const pgnTag = (k, v) => `[${k} "${str(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`;
  // PGN from the JSON fields, for answers without `pgn` (pgnInJson=false or an older cache)
  function buildPgn(raw, white, black, result) {
    const d = new Date(num(raw.createdAt) || 0), p2 = (x) => String(x).padStart(2, '0');
    const date = num(raw.createdAt) ? `${d.getUTCFullYear()}.${p2(d.getUTCMonth() + 1)}.${p2(d.getUTCDate())}` : '????.??.??';
    const tags = [pgnTag('Event', (raw.rated ? 'Rated ' : 'Casual ') + str(raw.speed || 'game')), pgnTag('Site', BASE + '/' + str(raw.id)), pgnTag('Date', date),
      pgnTag('White', white.name), pgnTag('Black', black.name), pgnTag('Result', result)];
    if (white.rating) tags.push(pgnTag('WhiteElo', white.rating));
    if (black.rating) tags.push(pgnTag('BlackElo', black.rating));
    const tc = timeControl(raw); if (tc) tags.push(pgnTag('TimeControl', tc.startsWith('1/') ? '-' : tc));
    if (raw.initialFen) { tags.push(pgnTag('FEN', raw.initialFen)); tags.push(pgnTag('SetUp', '1')); }
    const sans = str(raw.moves).trim().split(/\s+/).filter(Boolean);
    let ply0 = 0;
    const fm = /^\S+\s+([wb])\s+\S+\s+\S+\s+\d+\s+(\d+)/.exec(str(raw.initialFen));
    if (fm) ply0 = (+fm[2] - 1) * 2 + (fm[1] === 'b' ? 1 : 0);
    let mv = '';
    // raw.clocks (clocks=true): centiseconds left after each move -> {[%clk h:mm:ss]} so the review can show each player's time
    const ck = Array.isArray(raw.clocks) ? raw.clocks : [];
    const clkTxt = (cs) => { const ds = Math.max(0, Math.round((num(cs) || 0) / 10)), t = Math.floor(ds / 10), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
      return `{[%clk ${h}:${p2(m)}:${p2(t % 60)}${ds % 10 ? '.' + (ds % 10) : ''}]} `; };
    let prevClk = false;
    sans.forEach((s, i) => {
      const ply = ply0 + i;
      if (ply % 2 === 0) mv += (ply / 2 + 1) + '. '; else if (i === 0 || prevClk) mv += ((ply - 1) / 2 + 1) + '... ';
      mv += s + ' '; prevClk = num(ck[i]) != null; if (prevClk) mv += clkTxt(ck[i]);
    });
    return tags.join('\n') + '\n\n' + (mv + result).trim() + '\n';
  }

  const safeId = (id) => (/^[a-zA-Z0-9]{8}$/.test(str(id)) ? str(id) : null);

  function normalizeGame(raw, username) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const pl = raw.players && typeof raw.players === 'object' ? raw.players : {};
    const white = player(pl.white), black = player(pl.black);
    const gid = safeId(raw.id);
    const u = str(username).trim().toLowerCase();
    const you = !u ? null : white.id === u || white.name.toLowerCase() === u ? 'w' : black.id === u || black.name.toLowerCase() === u ? 'b' : null;
    const status = str(raw.status);
    const winner = raw.winner === 'white' ? 'w' : raw.winner === 'black' ? 'b' : null;
    const result = winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : NO_RESULT.has(status) || !status ? '*' : '1/2-1/2';
    if (winner) { (winner === 'w' ? white : black).result = 'win'; (winner === 'w' ? black : white).result = status || 'lose'; }
    else if (result === '1/2-1/2') { white.result = black.result = status; }
    delete white.id; delete black.id;
    const variant = str(raw.variant) || 'standard';
    const rules = variant === 'standard' || variant === 'fromPosition' ? 'chess' : variant;
    const plies = str(raw.moves).trim() ? str(raw.moves).trim().split(/\s+/).length : 0;
    const unsupportedReason = variant === 'chess960' ? 'Chess960 games are not supported yet'
      : rules !== 'chess' ? (VARIANTS[variant] || variant) + ' is not supported' : plies === 0 ? 'No moves were played' : null;
    const o = you === 'w' ? black : you === 'b' ? white : null;
    const pgn = typeof raw.pgn === 'string' && raw.pgn.trim() ? raw.pgn : gid && plies ? buildPgn(raw, white, black, result) : '';
    const endTime = num(raw.lastMoveAt) || num(raw.createdAt) || null;
    const op = raw.opening && typeof raw.opening === 'object' ? str(raw.opening.name).slice(0, 120) || null : null;
    return {
      id: 'li_' + (gid || 'x'), src: 'lichess', url: gid ? BASE + '/' + gid + (you === 'b' ? '/black' : '') : null, pgn, endTime,
      timeClass: timeClass(raw.speed), timeControl: timeControl(raw), tcText: tcText(raw), rated: !!raw.rated, rules,
      supported: !unsupportedReason && !!gid, unsupportedReason: unsupportedReason || (gid ? null : 'This game cannot be opened'),
      white, black, you, opp: o ? { name: o.name, rating: o.rating } : null, result,
      outcome: !you || (!winner && result !== '1/2-1/2') ? null : !winner ? 'draw' : winner === you ? 'win' : 'loss',
      reason: reasonText(status, winner, you), plies, opening: op,
    };
  }

  function toHistoryRecord(n) {
    n = n || {};
    const w = n.white || {}, b = n.black || {};
    return { id: n.id, date: n.endTime || Date.now(), pgn: CC.cleanPgn(n.pgn), result: n.result || '*', bot: null, color: n.you || null, moves: n.plies || 0,
      mode: 'import', tc: null, reason: n.reason || null, src: 'lichess', url: n.url || null, white: w.name || 'White', black: b.name || 'Black',
      wElo: w.rating == null ? null : w.rating, bElo: b.rating == null ? null : b.rating, opp: n.opp ? n.opp.name : null,
      oppElo: n.opp && n.opp.rating != null ? n.opp.rating : null, tcText: n.tcText || null, timeClass: n.timeClass || null };
  }

  // lichess.org/<8-char id>[4-char player id][/white|/black] -> {site, id, color}
  const WORDS = /^(training|practice|analysis|streamer|tutorial|features|coaching|insights|password|settings|resource|terms-of|calendar|download|variants|broadcast|tournament|classical)$/i;
  function parseGameUrl(text) {
    const m = /(?:^|[/.\s])lichess\.org\/(?:game\/export\/)?([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:\/(white|black))?\/?(?:[?#].*)?$/.exec(str(text).trim());
    if (!m || WORDS.test(m[1])) return null;
    return { site: 'lichess', id: m[1], color: m[2] === 'black' ? 'b' : m[2] === 'white' ? 'w' : null };
  }

  function normalizeProfile(raw, username) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const user = str(raw.id).trim().toLowerCase() || str(username).trim().toLowerCase();
    const display = str(raw.username).toLowerCase() === user && raw.username ? str(raw.username) : user;
    const perfs = raw.perfs && typeof raw.perfs === 'object' ? raw.perfs : {};
    const r = (k) => { const p = perfs[k]; if (!p || typeof p !== 'object') return null; const n = num(p.rating); return n && n > 0 && (k === 'puzzle' || num(p.games) !== 0) ? n : null; };
    const pr = raw.profile && typeof raw.profile === 'object' ? raw.profile : {};
    const name = (str(pr.realName).trim() || [str(pr.firstName).trim(), str(pr.lastName).trim()].filter(Boolean).join(' ')).slice(0, 80) || null;
    return { username: user, display, avatar: null, title: /^[A-Z]{1,4}$/.test(str(raw.title)) ? raw.title : null, name,
      joined: num(raw.createdAt), lastOnline: num(raw.seenAt), disabled: !!(raw.disabled || raw.tosViolation),
      ratings: { bullet: r('bullet'), blitz: r('blitz'), rapid: r('rapid'), classical: r('classical'), correspondence: r('correspondence'), puzzle: r('puzzle') } };
  }

  // ---- API client ----
  const MSG = {
    offline: 'You\'re offline. Connect to the internet, or paste a PGN instead.',
    blocked: 'Lichess refused the request from this browser. Try again later, or paste the game\'s PGN instead.',
    rate_limited: 'Lichess is limiting requests from this device right now. Wait a minute, then try again.',
    timeout: 'Lichess took too long to answer. Check your connection and try again.',
    server: 'Lichess had a problem answering. Try again in a moment.',
    bad_data: 'Lichess sent data we could not read. Try again later, or paste a PGN instead.',
    cancelled: 'Cancelled.',
  };
  const err = (kind, status, error) => { const e = { ok: false, kind, error: error || MSG[kind] }; if (status != null) e.status = status; return e; };
  const TTL = 120000, PROFILE_TTL = 600000, COOLDOWN = 60000;
  const ACCEPT = { ndjson: 'application/x-ndjson', json: 'application/json', pgn: 'application/x-chess-pgn' };

  function createClient(opts) {
    opts = opts || {};
    const fetchFn = opts.fetch || ((u, i) => root.fetch(u, i));
    const timeoutMs = opts.timeoutMs > 0 ? opts.timeoutMs : 15000;
    const maxRetries = opts.maxRetries >= 0 ? opts.maxRetries : 2;
    const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const now = opts.now || (() => Date.now());
    const isOnline = opts.isOnline || (() => (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true));
    const cache = new Map();
    let tail = Promise.resolve(), gen = 0, ctrl = null, onCancel = null, cancelP = null, coolUntil = 0;
    const newCancelP = () => { cancelP = new Promise((r) => { onCancel = r; }); };
    newCancelP();

    function cancel() { gen++; if (ctrl) try { ctrl.abort(); } catch (e) { /* ignore */ } onCancel('cancelled'); newCancelP(); }

    function enqueue(job) {
      const g = gen;
      const p = tail.then(() => (g !== gen ? err('cancelled') : job(g))).catch(() => err('bad_data'));
      tail = p.then(() => null, () => null);
      return p;
    }

    // one GET with retries -> {ok:true, text} | Err; notFound = message for a 404
    async function get(url, accept, g, notFound) {
      for (let attempt = 0; ; attempt++) {
        if (g !== gen) return err('cancelled');
        if (!isOnline()) return err('offline');
        if (now() < coolUntil) return err('rate_limited', 429);
        const ac = typeof AbortController === 'function' ? new AbortController() : null;
        ctrl = ac;
        let timer, timedOut = false;
        const timeP = new Promise((r) => { timer = setTimeout(() => { timedOut = true; if (ac) try { ac.abort(); } catch (e) { /* ignore */ } r('timeout'); }, timeoutMs); });
        let res, body;
        try {
          const init = { headers: { Accept: accept } }; if (ac) init.signal = ac.signal;
          const run = (async () => { const r = await fetchFn(url, init); const t = r.status === 200 ? await r.text() : ''; return [r, t]; })();
          run.catch(() => null);
          const out = await Promise.race([run, timeP, cancelP]);
          if (out === 'timeout') return err('timeout');
          if (out === 'cancelled' || g !== gen) return err('cancelled');
          [res, body] = out;
        } catch (e) {
          if (g !== gen) return err('cancelled');
          if (timedOut) return err('timeout');
          return isOnline() ? err('blocked') : err('offline');
        } finally { clearTimeout(timer); if (ctrl === ac) ctrl = null; }
        const st = res.status;
        if (st === 200) return { ok: true, text: str(body) };
        if (st === 404 || st === 410) return err('not_found', st, notFound);
        if (st === 401 || st === 403) return err('blocked', st);
        if (st === 429) { coolUntil = now() + COOLDOWN; return err('rate_limited', st); }
        if (st >= 500) {
          if (attempt >= maxRetries) return err('server', st);
          const w = await Promise.race([Promise.resolve(sleep(Math.min(1000 * Math.pow(2, attempt), 10000))).then(() => 'slept'), cancelP]);
          if (w === 'cancelled' || g !== gen) return err('cancelled');
          continue;
        }
        return err('server', st);
      }
    }

    function cached(url) { const c = cache.get(url); return c && (c.ttl === Infinity || now() - c.t < c.ttl) ? c.value : null; }
    const fresh = (o) => !!(o && o.fresh);
    const noPlayer = (u) => `No Lichess player called ${u}.`;
    const ts = (v) => { const n = num(v); return n && n > 0 ? n : null; };

    function listGames(username, o) {
      o = o || {};
      const n = normalizeUsername(username);
      if (!n.ok) return Promise.resolve(err('bad_username', null, n.error));
      const max = Math.max(1, Math.min(100, num(o.max) || 30)), since = ts(o.since), until = ts(o.until);
      let url = `${BASE}/api/games/user/${encodeURIComponent(n.username)}?max=${max}&pgnInJson=true&clocks=true&evals=false&opening=true&moves=true&sort=dateDesc`;
      if (since) url += '&since=' + since;
      if (until) url += '&until=' + until;
      const pack = (games) => ({ ok: true, games: games.slice(), more: games.length >= max, nextUntil: games.length ? Math.max(1, Math.min(...games.map((x) => x.endTime || now())) - 1) : null });
      const hit = fresh(o) ? null : cached(url);
      if (hit) return Promise.resolve(pack(hit));
      return enqueue(async (g) => {
        const r = await get(url, ACCEPT.ndjson, g, noPlayer(n.username));
        if (!r.ok) return r;
        const rows = parseNdjson(r.text);
        if (!rows.length && r.text.trim()) return err('bad_data');
        const games = rows.filter((x) => x.id).map((x) => normalizeGame(x, n.username));
        games.sort((a, b) => (b.endTime || 0) - (a.endTime || 0));
        cache.set(url, { t: now(), ttl: until ? Infinity : TTL, value: games });
        return pack(games);
      });
    }

    function getProfile(username, o) {
      const n = normalizeUsername(username);
      if (!n.ok) return Promise.resolve(err('bad_username', null, n.error));
      const url = BASE + '/api/user/' + encodeURIComponent(n.username), hit = fresh(o) ? null : cached(url);
      if (hit) return Promise.resolve({ ok: true, profile: JSON.parse(JSON.stringify(hit)) });
      return enqueue(async (g) => {
        const r = await get(url, ACCEPT.json, g, noPlayer(n.username));
        if (!r.ok) return r;
        let d; try { d = JSON.parse(r.text); } catch (e) { return err('bad_data', 200); }
        if (!d || typeof d !== 'object' || Array.isArray(d)) return err('bad_data');
        const value = normalizeProfile(d, n.username);
        if (value.disabled) return err('not_found', 200, `The Lichess account ${value.display} is closed.`);
        cache.set(url, { t: now(), ttl: PROFILE_TTL, value });
        return { ok: true, profile: JSON.parse(JSON.stringify(value)) };
      });
    }

    function getGamePgn(id, o) {
      id = safeId(id);
      if (!id) return Promise.resolve(err('bad_data', null, 'That is not a Lichess game link.'));
      const url = `${BASE}/game/export/${id}?clocks=true&evals=false`, hit = fresh(o) ? null : cached(url);
      if (hit) return Promise.resolve({ ok: true, id, pgn: hit });
      return enqueue(async (g) => {
        const r = await get(url, ACCEPT.pgn, g, 'That Lichess game was not found. Check the link, or copy the PGN on Lichess and paste it here.');
        if (!r.ok) return r;
        if (!/\[\s*\w+\s+"/.test(r.text) && !/\b1\.\s*\S/.test(r.text)) return err('bad_data');
        cache.set(url, { t: now(), ttl: Infinity, value: r.text });
        return { ok: true, id, pgn: r.text };
      });
    }

    return { listGames, getProfile, getGamePgn, cancel };
  }

  const api = { BASE, normalizeUsername, createClient, normalizeGame, toHistoryRecord, normalizeProfile, parseNdjson, parseGameUrl, tcText, timeClass, reasonText, buildPgn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Lichess = api;
})(this);
