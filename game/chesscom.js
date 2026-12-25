/* chesscom.js - chess.com PubAPI client + game normalisation + PGN paste helpers (pure, no DOM).
   UMD: global `ChessCom` (browser; needs pgn.js loaded before use) or require('./chesscom.js') (node).
   Not affiliated with Chess.com. Requests go straight from the browser to api.chess.com (CORS *), no custom headers.
   normalizeUsername(input)            -> {ok:true, username (lower-case)} | {ok:false, error}; accepts '@X', profile URLs
   createClient({fetch, timeoutMs=15000, maxRetries=3, sleep(ms), now(), isOnline()}) -> client:
     listArchives(user, {fresh}?)      -> Promise<{ok:true, months:[{year, month, key:'YYYY-MM', label, url}] newest first} | Err>
     listGames(user, year, month, {fresh}?) -> Promise<{ok:true, games:[normalizeGame...] newest first} | Err>
     getProfile(user, {fresh}?)        -> Promise<{ok:true, profile:normalizeProfile(...)} | Err>   (cached 10 min)
     getStats(user, {fresh}?)          -> Promise<{ok:true, stats:normalizeStats(...)} | Err>       (cached 10 min)
                                          {fresh:true} skips the cache read (the answer still refreshes the cache)
     cancel()                          abort the request in flight and drop the queue (those resolve Err kind 'cancelled')
     Serial queue, retries 429/5xx (1s,2s,4s or Retry-After, cap 10s), per-attempt timeout, memory cache
     (archives + current month 2 min, past months for the client's life). Never throws.
     Err = {ok:false, kind:'bad_username'|'not_found'|'offline'|'blocked'|'rate_limited'|'timeout'|'server'|'bad_data'|'cancelled', error, status?}
   normalizeGame(raw, username?)       -> {id:'cc_<uuid>', src, url, pgn, endTime(ms), timeClass, timeControl, tcText, rated, rules,
                                          supported, unsupportedReason, white/black:{name,rating,result}, you, opp, result,
                                          outcome, reason, plies, opening}
   toHistoryRecord(n)                  -> Store.history record (mode:'import'), see IMPORT-PLAN.md
   pasteToRecord(text, {username?, youColor?:'w'|'b'|null|'auto'}) -> {ok:true, record, warning?} | {ok:false, error}
                                          (youColor null = review both sides; undefined/'auto' = match username)
   cleanPgn(text) / splitPgn(text) -> [pgn] / parseGameUrl(text) -> {site, id, kind?} | null
   normalizeProfile(raw, user?) -> {username, display, avatar|null, title|null, name|null, joined ms|null, lastOnline ms|null}
   normalizeStats(raw) -> {rapid, blitz, bullet, daily, puzzle} (ratings or null) / safeAvatar(url) -> url|null (chesscomfiles.com https only)
   formatTc('600+5') -> '10+5' / reasonText(code, winner 'w'|'b'|null, you 'w'|'b'|null) -> 'Won by checkmate' */
(function (root) {
  'use strict';
  const NODE = typeof require === 'function' && typeof module !== 'undefined';
  const PGN = NODE ? require('./pgn.js') : { get parse() { return root.PGN.parse; } }; // lazy in the browser
  const API_BASE = 'https://api.chess.com/pub/player/';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const VARIANTS = { bughouse: 'Bughouse', crazyhouse: 'Crazyhouse', threecheck: '3-check', kingofthehill: 'King of the Hill', oddschess: 'Odds chess' };
  const DRAWS = { agreed: 'Draw by agreement', repetition: 'Draw by repetition', stalemate: 'Draw by stalemate', insufficient: 'Draw by insufficient material',
    '50move': 'Draw by the 50-move rule', timevsinsufficient: 'Draw: timeout vs insufficient material' };
  const HOW = { checkmated: ' by checkmate', resigned: ' by resignation', timeout: ' on time', lose: '', kingofthehill: ', king reached the hill',
    threecheck: ' by three checks', bughousepartnerlose: ', partner lost' };
  const SIDE = { w: 'White', b: 'Black' };
  const str = (v) => (v == null ? '' : String(v));
  const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };

  function normalizeUsername(input) {
    let s = str(input).trim();
    if (!s) return { ok: false, error: 'Enter a chess.com username' };
    const m = /chess\.com\/(?:member|stats\/[a-z]+(?:\/[a-z0-9]+)?|profile|games\/archive)\/([^/?#\s]+)/i.exec(s);
    if (m) s = m[1]; else if (/^(?:https?:\/\/|www\.)/i.test(s)) return { ok: false, error: 'That link is not a chess.com profile' };
    s = s.replace(/^@+/, '').replace(/\/+$/, '').trim().toLowerCase();
    try { s = decodeURIComponent(s); } catch (e) { /* keep */ }
    if (!/^[a-z0-9_-]{3,30}$/.test(s)) return { ok: false, error: 'That doesn\'t look like a chess.com username (3-30 letters, digits, _ or -)' };
    return { ok: true, username: s };
  }

  // '180' -> '3+0', '600+5' -> '10+5', '30' -> '30s+0', '1/86400' -> '1 day', '1/259200' -> '3 days'
  function formatTc(tc) {
    const s = str(tc).trim();
    let m = /^1\/(\d+)$/.exec(s);
    if (m) { const d = Math.round(+m[1] / 86400); return d >= 1 ? d + (d === 1 ? ' day' : ' days') : null; }
    m = /^(\d+)(?:\+(\d+(?:\.\d+)?))?$/.exec(s);
    if (!m || +m[1] <= 0) return null;
    const base = +m[1], inc = m[2] ? +m[2] : 0;
    return (base < 60 ? base + 's' : String(Math.round(base / 60 * 100) / 100)) + '+' + inc;
  }

  // code = how the game ended (the loser's code, or the draw code); winner 'w'|'b'|null; you 'w'|'b'|null
  function reasonText(code, winner, you) {
    code = str(code);
    if (!winner) return DRAWS[code] || 'Draw';
    const won = you ? you === winner : null, loser = winner === 'w' ? 'b' : 'w';
    if (code === 'abandoned') return won === null ? `${SIDE[winner]} won: ${SIDE[loser]} abandoned` : won ? 'Won: opponent abandoned' : 'Lost: abandoned';
    const how = HOW[code] || '';
    return (won === null ? SIDE[winner] + ' won' : won ? 'Won' : 'Lost') + how;
  }

  // movetext only: tags, comments, variations, NAGs, move numbers, results removed -> SAN tokens
  function sanTokens(pgn) {
    let t = str(pgn).replace(/\r/g, '').replace(/^\s*\[\w+\s+"(?:[^"\\]|\\.)*"\]\s*$/gm, ' ').replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
    let depth = 0, flat = '';
    for (const ch of t) { if (ch === '(') depth++; else if (ch === ')') depth = Math.max(0, depth - 1); else if (!depth) flat += ch; }
    return flat.replace(/\$\d+/g, ' ').replace(/\d+\s*\.(\.\.)?/g, ' ').split(/\s+/)
      .filter((x) => /^(?:[KQRBN]?[a-h]?[1-8]?[x:]?[a-h][1-8](?:=?[QRBN])?|[O0]-[O0](?:-[O0])?)[+#]?[!?]*$/.test(x));
  }
  const tagOf = (pgn, k) => { const m = new RegExp('^\\s*\\[' + k + '\\s+"((?:[^"\\\\]|\\\\.)*)"\\]', 'm').exec(str(pgn)); return m ? m[1] : null; };

  // 'https://www.chess.com/openings/Closed-Sicilian-Defense-Grand-Prix-Attack-3...g6-4.Bc4' -> 'Closed Sicilian Defense Grand Prix Attack'
  function openingName(url) {
    let seg = str(url).split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop();
    if (!seg || !/\/openings\//.test(str(url))) return null;
    try { seg = decodeURIComponent(seg); } catch (e) { /* keep */ }
    const name = seg.replace(/(?:\.\.\.|-\d+\.).*$/, '').replace(/-+/g, ' ').trim();
    return name || null;
  }

  function resultFrom(wr, br) {
    if (wr === 'win') return '1-0';
    if (br === 'win') return '0-1';
    if (DRAWS[wr] || DRAWS[br]) return '1/2-1/2';
    return '*';
  }

  function normalizeGame(raw, username) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const side = (p) => { p = p && typeof p === 'object' ? p : {}; return { name: str(p.username) || '?', rating: num(p.rating), result: str(p.result) || null }; };
    const white = side(raw.white), black = side(raw.black);
    const url = /^https:\/\/www\.chess\.com\//.test(str(raw.url)) ? raw.url : null;
    const id = 'cc_' + (str(raw.uuid) || str(raw.url).replace(/\/+$/, '').split('/').pop() || 'x');
    const u = str(username).trim().toLowerCase();
    const you = !u ? null : white.name.toLowerCase() === u ? 'w' : black.name.toLowerCase() === u ? 'b' : null;
    const result = resultFrom(white.result, black.result);
    const winner = result === '1-0' ? 'w' : result === '0-1' ? 'b' : null;
    const code = winner === 'w' ? black.result : winner === 'b' ? white.result : DRAWS[white.result] ? white.result : black.result;
    const rules = str(raw.rules) || 'chess', plies = sanTokens(raw.pgn).length;
    const unsupportedReason = rules === 'chess960' ? 'Chess960 games are not supported yet'
      : rules !== 'chess' ? (VARIANTS[rules] || rules) + ' is not supported' : plies === 0 ? 'No moves were played' : null;
    const o = you === 'w' ? black : you === 'b' ? white : null;
    const endTime = Number.isFinite(+raw.end_time) && raw.end_time ? +raw.end_time * 1000 : null;
    return {
      id, src: 'chess.com', url, pgn: str(raw.pgn), endTime, timeClass: str(raw.time_class) || null, timeControl: raw.time_control == null ? null : String(raw.time_control),
      tcText: formatTc(raw.time_control), rated: !!raw.rated, rules, supported: !unsupportedReason, unsupportedReason,
      white, black, you, opp: o ? { name: o.name, rating: o.rating } : null, result,
      outcome: !you || !winner && result !== '1/2-1/2' ? null : !winner ? 'draw' : winner === you ? 'win' : 'loss',
      reason: result === '*' ? null : reasonText(code, winner, you), plies,
      opening: openingName(raw.eco || tagOf(raw.pgn, 'ECOUrl')),
    };
  }

  // Normalise line ends, tidy spaces, drop {[%eval ..]}/{[%emt ..]}-style commands (keep text comments and the [%clk h:mm:ss]
  // clock times, which the review screen shows); tag lines untouched. keepClk=false also drops the clocks (used for stable ids).
  function cleanPgn(text, keepClk) {
    keepClk = keepClk !== false;
    const lines = str(text).replace(/\r\n?/g, '\n').split('\n'), out = []; let chunk = [];
    const isTag = (l) => /^\s*\[\w+\s+"(?:[^"\\]|\\.)*"\]\s*$/.test(l);
    const flush = () => {
      if (!chunk.length) return;
      let t = chunk.join('\n').replace(/\{([^}]*)\}/g, (_, c) => {
        const r = c.replace(/\[%(\w+)[^\]]*\]/g, (m, k) => (keepClk && k === 'clk' ? ' ' + m.replace(/\s+/g, ' ') + ' ' : ' ')).replace(/\s+/g, ' ').trim();
        return r ? '{' + r + '}' : ' ';
      });
      t = t.replace(/([^\s{}()\]])[ \t]+\d+\.\.\.[ \t]*/g, '$1 '); // '1. e4 1... c5' -> '1. e4 c5' once the clock comment is gone
      chunk = t.split('\n').map((l) => l.replace(/[ \t]{2,}/g, ' ').trim());
      out.push(...chunk); chunk = [];
    };
    for (const l of lines) { if (isTag(l)) { flush(); out.push(l.trim()); } else chunk.push(l); }
    flush();
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  function splitPgn(text) {
    const games = []; let cur = [], moves = false;
    for (const l of str(text).replace(/\r\n?/g, '\n').split('\n')) {
      const tag = /^\s*\[\w+\s+"/.test(l);
      if (tag && moves) { games.push(cur.join('\n')); cur = []; moves = false; }
      if (!tag && l.trim()) moves = true;
      cur.push(l);
    }
    games.push(cur.join('\n'));
    return games.map((g) => g.trim()).filter(Boolean);
  }

  const LICHESS_WORDS = /^(training|practice|analysis|streamer|tutorial|features|coaching|insights|password|settings|resource|terms-of|calendar|download|variants)$/i;
  function parseGameUrl(text) {
    const s = str(text).trim();
    let m = /(?:^|[/.\s])chess\.com\/(analysis\/)?game\/(live|daily)\/(\d+)/i.exec(s);
    if (m) return { site: 'chess.com', id: m[3], kind: m[1] ? 'analysis' : m[2].toLowerCase() };
    m = /(?:^|[/.\s])chess\.com\/(live|daily)\/game\/(\d+)/i.exec(s);
    if (m) return { site: 'chess.com', id: m[2], kind: m[1].toLowerCase() };
    m = /(?:^|[/.\s])lichess\.org\/([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:\/(?:white|black))?\/?(?:[?#].*)?$/.exec(s);
    if (m && !LICHESS_WORDS.test(m[1])) return { site: 'lichess', id: m[1] };
    return null;
  }

  // only https images from chess.com's CDN (*.chesscomfiles.com), no characters that could break out of an attribute
  function safeAvatar(u) {
    u = str(u).trim();
    return /^https:\/\/(?:[a-z0-9-]+\.)*chesscomfiles\.com\/[^\s"'<>`\\]*$/i.test(u) && u.length < 600 ? u : null;
  }
  const secs = (v) => (Number.isFinite(+v) && +v > 0 ? +v * 1000 : null);

  // PubAPI /player/<user>: `username` is lower-case; the profile `url` ends with the name as the player writes it
  function normalizeProfile(raw, username) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const user = str(raw.username).trim().toLowerCase() || str(username).trim().toLowerCase();
    let display = user;
    const seg = str(raw.url).split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop();
    if (/^https:\/\/www\.chess\.com\/member\//i.test(str(raw.url)) && seg && seg.toLowerCase() === user) display = seg;
    else if (str(raw.username).toLowerCase() === user && str(raw.username)) display = str(raw.username);
    const title = /^[A-Z]{1,4}$/.test(str(raw.title)) ? raw.title : null;
    const name = str(raw.name).trim().slice(0, 80) || null;
    return { username: user, display, avatar: safeAvatar(raw.avatar), title, name, joined: secs(raw.joined), lastOnline: secs(raw.last_online) };
  }

  // PubAPI /player/<user>/stats: chess_rapid.last.rating etc.
  function normalizeStats(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const r = (k, w) => { const o = raw[k] && typeof raw[k] === 'object' ? raw[k][w] : null; const n = o && typeof o === 'object' ? num(o.rating) : null; return n != null && n > 0 ? n : null; };
    return { rapid: r('chess_rapid', 'last'), blitz: r('chess_blitz', 'last'), bullet: r('chess_bullet', 'last'), daily: r('chess_daily', 'last'), puzzle: r('tactics', 'highest') };
  }

  function toHistoryRecord(n) {
    n = n || {};
    const w = n.white || {}, b = n.black || {};
    return { id: n.id, date: n.endTime || Date.now(), pgn: cleanPgn(n.pgn), result: n.result || '*', bot: null, color: n.you || null, moves: n.plies || 0,
      mode: 'import', tc: null, reason: n.reason || null, src: n.src || 'chess.com', url: n.url || null, white: w.name || 'White', black: b.name || 'Black',
      wElo: w.rating == null ? null : w.rating, bElo: b.rating == null ? null : b.rating, opp: n.opp ? n.opp.name : null,
      oppElo: n.opp && n.opp.rating != null ? n.opp.rating : null, tcText: n.tcText || null, timeClass: n.timeClass || null };
  }

  function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }

  // 'Hikaru won by resignation' / 'Game drawn by repetition' -> your view when you is known
  function terminationText(t, names, you) {
    t = str(t).trim(); if (!t) return null;
    let m = /^(.+?) won (by .+|on time|.*)$/i.exec(t);
    if (m) {
      const win = m[1].toLowerCase() === names.w.toLowerCase() ? 'w' : m[1].toLowerCase() === names.b.toLowerCase() ? 'b' : null;
      const how = m[2].trim();
      if (win && you) return (win === you ? 'Won' : 'Lost') + (how ? ' ' + how : '');
      if (win) return SIDE[win] + ' won' + (how ? ' ' + how : '');
      return t;
    }
    m = /^game drawn (.+)$/i.exec(t);
    return m ? 'Draw ' + m[1] : t;
  }

  function pasteToRecord(text, opts) {
    opts = opts || {};
    try {
      const all = splitPgn(text);
      if (!all.length) return { ok: false, error: 'Paste a PGN first' };
      const clean = cleanPgn(all[0]);
      const vt = /^\s*\[Variant\s+"\s*(king of the hill|crazyhouse|fog of war|dark ?chess)\s*"\]/im.exec(all[0]); // other game modes: the review is for standard chess
      if (vt) return { ok: false, error: `This is a ${vt[1]} game. Only standard chess games can be imported.` };
      let g; try { g = PGN.parse(clean); } catch (e) { g = { error: 'Could not read that text' }; }
      const moves = (g && g.moves) || [];
      if (!moves.length) return { ok: false, error: 'No moves found in this PGN' };
      const tags = g.tags || {}, warn = [];
      if (g.error && !g.cut) warn.push(`Loaded up to move ${Math.ceil(moves.length / 2)}: ${g.error}`);
      if (all.length > 1) warn.push(`${all.length} games found; loaded the first`);
      const white = tags.White || 'White', black = tags.Black || 'Black';
      let you = null;
      if (opts.youColor === 'w' || opts.youColor === 'b') you = opts.youColor;
      else if (opts.youColor !== null) {
        const u = str(opts.username).trim().toLowerCase().replace(/^@/, '');
        you = !u ? null : white.toLowerCase() === u ? 'w' : black.toLowerCase() === u ? 'b' : null;
      }
      const result = /^(1-0|0-1|1\/2-1\/2|\*)$/.test(tags.Result || '') ? tags.Result : (g.result || '*');
      const site = str(tags.Link) + ' ' + str(tags.Site);
      const src = /chess\.com/i.test(site) ? 'chess.com' : /lichess/i.test(site) ? 'lichess' : 'pgn';
      const url = [tags.Link, tags.Site].find((x) => /^https:\/\/(?:www\.)?(?:chess\.com|lichess\.org)\//i.test(str(x))) || null;
      const d = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(tags.UTCDate || tags.Date || ''), tm = /^(\d{2}):(\d{2}):(\d{2})$/.exec(tags.UTCTime || '');
      let date = d ? Date.UTC(+d[1], +d[2] - 1, +d[3], tm ? +tm[1] : 12, tm ? +tm[2] : 0, tm ? +tm[3] : 0) : NaN;
      if (!Number.isFinite(date)) date = Date.now();
      const movetext = cleanPgn(all[0], false).replace(/^\s*\[\w+\s+"(?:[^"\\]|\\.)*"\]\s*$/gm, '').replace(/\s+/g, ' ').trim();
      const wElo = num(tags.WhiteElo), bElo = num(tags.BlackElo);
      const winner = result === '1-0' ? 'w' : result === '0-1' ? 'b' : null;
      const reason = terminationText(tags.Termination, { w: white, b: black }, you)
        || (result === '*' ? null : !winner ? 'Draw' : you ? (winner === you ? 'Won' : 'Lost') : SIDE[winner] + ' won');
      const record = { id: 'pg_' + fnv(movetext + '|' + white + '|' + black + '|' + str(tags.Date)), date, pgn: clean, result, bot: null, color: you,
        moves: moves.length, mode: 'import', tc: null, reason, src, url, white, black, wElo, bElo,
        opp: you ? (you === 'w' ? black : white) : null, oppElo: you ? (you === 'w' ? bElo : wElo) : null,
        tcText: formatTc(tags.TimeControl), timeClass: null };
      const out = { ok: true, record };
      if (warn.length) out.warning = warn.join('. ');
      if (g.cut) out.cut = `This game goes on in a comment that could not be read. Only the first ${moves.length} half-moves can be opened.`; // the rest after a played-on illegal move (pgn.js)
      return out;
    } catch (e) { return { ok: false, error: 'Could not read that PGN' }; }
  }

  // ---- API client ----
  const MSG = {
    offline: 'You\'re offline. Connect to the internet, or paste a PGN instead.',
    blocked: 'chess.com refused the request from this browser. Try again later, or paste the game\'s PGN instead.',
    rate_limited: 'chess.com is busy right now (too many requests). Wait a minute and try again.',
    timeout: 'chess.com took too long to answer. Check your connection and try again.',
    server: 'chess.com had a problem answering. Try again in a moment.',
    bad_data: 'chess.com sent data we could not read. Try again later, or paste a PGN instead.',
    cancelled: 'Cancelled.',
  };
  const err = (kind, status, error) => { const e = { ok: false, kind, error: error || MSG[kind] }; if (status != null) e.status = status; return e; };
  const TTL = 120000, PROFILE_TTL = 600000;

  function createClient(opts) {
    opts = opts || {};
    const fetchFn = opts.fetch || ((u, i) => root.fetch(u, i));
    const timeoutMs = opts.timeoutMs > 0 ? opts.timeoutMs : 15000;
    const maxRetries = opts.maxRetries >= 0 ? opts.maxRetries : 3;
    const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const now = opts.now || (() => Date.now());
    const isOnline = opts.isOnline || (() => (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true));
    const cache = new Map();
    let tail = Promise.resolve(), gen = 0, ctrl = null, onCancel = null, cancelP = null;
    const newCancelP = () => { cancelP = new Promise((r) => { onCancel = r; }); };
    newCancelP();

    function cancel() { gen++; if (ctrl) try { ctrl.abort(); } catch (e) { /* ignore */ } onCancel('cancelled'); newCancelP(); }

    function enqueue(job) {
      const g = gen;
      const p = tail.then(() => (g !== gen ? err('cancelled') : job(g))).catch(() => err('bad_data'));
      tail = p.then(() => null, () => null);
      return p;
    }

    // one GET with retries -> {ok:true, data} | Err
    async function getJSON(url, g, user) {
      for (let attempt = 0; ; attempt++) {
        if (g !== gen) return err('cancelled');
        if (!isOnline()) return err('offline');
        const ac = typeof AbortController === 'function' ? new AbortController() : null;
        ctrl = ac;
        let timer, timedOut = false;
        const timeP = new Promise((r) => { timer = setTimeout(() => { timedOut = true; if (ac) try { ac.abort(); } catch (e) { /* ignore */ } r('timeout'); }, timeoutMs); });
        let res, body;
        try {
          const run = (async () => { const r = await fetchFn(url, ac ? { signal: ac.signal } : undefined); const t = r.status === 200 ? await r.text() : ''; return [r, t]; })();
          run.catch(() => null); // a late rejection after timeout/cancel must not go unhandled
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
        if (st === 200) { try { return { ok: true, data: JSON.parse(body) }; } catch (e) { return err('bad_data', st); } }
        if (st === 404 || st === 410) return err('not_found', st, `No chess.com player called ${user}.`);
        if (st === 403) return err('blocked', st);
        if (st === 429 || st >= 500) {
          if (attempt >= maxRetries) return err(st === 429 ? 'rate_limited' : 'server', st);
          let wait = 1000 * Math.pow(2, attempt);
          const ra = res.headers && typeof res.headers.get === 'function' ? parseFloat(res.headers.get('Retry-After')) : NaN;
          if (Number.isFinite(ra) && ra >= 0) wait = ra * 1000;
          wait = Math.min(wait, 10000);
          const w = await Promise.race([Promise.resolve(sleep(wait)).then(() => 'slept'), cancelP]);
          if (w === 'cancelled' || g !== gen) return err('cancelled');
          continue;
        }
        return err('server', st);
      }
    }

    function cached(url) { const c = cache.get(url); return c && (c.ttl === Infinity || now() - c.t < c.ttl) ? c.value : null; }

    const fresh = (o) => !!(o && o.fresh);

    function listArchives(username, o) {
      const n = normalizeUsername(username);
      if (!n.ok) return Promise.resolve(err('bad_username', null, n.error));
      const url = API_BASE + encodeURIComponent(n.username) + '/games/archives', hit = fresh(o) ? null : cached(url);
      if (hit) return Promise.resolve({ ok: true, months: hit.slice() });
      return enqueue(async (g) => {
        const r = await getJSON(url, g, n.username);
        if (!r.ok) return r;
        if (!r.data || !Array.isArray(r.data.archives)) return err('bad_data');
        const months = [];
        for (const a of r.data.archives) {
          const m = /\/games\/(\d{4})\/(\d{1,2})\/?$/.exec(str(a));
          if (!m) continue;
          const year = +m[1], month = +m[2];
          if (month < 1 || month > 12) continue;
          months.push({ year, month, key: `${year}-${String(month).padStart(2, '0')}`, label: `${MONTHS[month - 1]} ${year}`, url: a });
        }
        months.sort((x, y) => (x.key < y.key ? 1 : x.key > y.key ? -1 : 0));
        cache.set(url, { t: now(), ttl: TTL, value: months });
        return { ok: true, months: months.slice() };
      });
    }

    function listGames(username, year, month, o) {
      const n = normalizeUsername(username);
      if (!n.ok) return Promise.resolve(err('bad_username', null, n.error));
      year = +year; month = +month;
      if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || year < 2000) return Promise.resolve(err('bad_data', null, 'That month is not valid.'));
      const url = `${API_BASE}${encodeURIComponent(n.username)}/games/${year}/${String(month).padStart(2, '0')}`, hit = fresh(o) ? null : cached(url);
      if (hit) return Promise.resolve({ ok: true, games: hit.slice() });
      return enqueue(async (g) => {
        const r = await getJSON(url, g, n.username);
        if (!r.ok) return r;
        if (!r.data || !Array.isArray(r.data.games)) return err('bad_data');
        const games = r.data.games.filter((x) => x && typeof x === 'object').map((x) => normalizeGame(x, n.username)).reverse();
        games.sort((a, b) => (b.endTime || 0) - (a.endTime || 0));
        const d = new Date(now()), past = year * 12 + month < d.getUTCFullYear() * 12 + d.getUTCMonth() + 1;
        cache.set(url, { t: now(), ttl: past ? Infinity : TTL, value: games });
        return { ok: true, games: games.slice() };
      });
    }

    // GET API_BASE + user (+ suffix), normalised by fn, cached 10 min
    function small(username, suffix, key, fn, o) {
      const n = normalizeUsername(username);
      if (!n.ok) return Promise.resolve(err('bad_username', null, n.error));
      const url = API_BASE + encodeURIComponent(n.username) + suffix, hit = fresh(o) ? null : cached(url);
      if (hit) return Promise.resolve({ ok: true, [key]: Object.assign({}, hit) });
      return enqueue(async (g) => {
        const r = await getJSON(url, g, n.username);
        if (!r.ok) return r;
        if (!r.data || typeof r.data !== 'object' || Array.isArray(r.data)) return err('bad_data');
        const value = fn(r.data, n.username);
        cache.set(url, { t: now(), ttl: PROFILE_TTL, value });
        return { ok: true, [key]: Object.assign({}, value) };
      });
    }
    const getProfile = (username, o) => small(username, '', 'profile', normalizeProfile, o);
    const getStats = (username, o) => small(username, '/stats', 'stats', normalizeStats, o);

    return { listArchives, listGames, getProfile, getStats, cancel };
  }

  const api = { API_BASE, normalizeUsername, createClient, normalizeGame, cleanPgn, toHistoryRecord, splitPgn, parseGameUrl, pasteToRecord, reasonText, formatTc, normalizeProfile, normalizeStats, safeAvatar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ChessCom = api;
})(this);
