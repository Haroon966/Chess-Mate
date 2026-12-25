// variant-bot.js: the bots' search for the other game modes (variants.js). Browser (global VariantBot), worker and Node.
// Loading it makes Bot.choose() hand positions of a mode over to choose() below; standard positions go to bot.js as before.
// The bot profiles (bots.js, personas.js): depth, time (ms), sigma (noise on the score of each move), blunder (chance of a random move).
// `eyes` (hard moves are missed) is for standard chess; bots that have it carry their numbers for the other modes in `modes`.
// Opening books and personality weights are for standard chess and are not used.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && typeof require !== 'undefined';
  const Chess = root.Chess || (isNode ? require('./engine.js') : null), Bot = root.Bot || (isNode ? require('./bot.js') : null);
  const Variants = root.Variants || (isNode ? require('./variants.js') : null);
  const { RULES, STD, onHill } = Variants, { attacked, kingSq, opp } = STD;
  const INF = 1e9, MATE = 99000, CAP = 1500; // CAP: time for bots without a time budget of their own
  const VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
  class Timeout extends Error {}

  // king steps to the hill (0 = on it)
  const hillDist = (sq) => { const r = sq >> 3, c = sq & 7; return Math.max(r < 3 ? 3 - r : r > 4 ? r - 4 : 0, c < 3 ? 3 - c : c > 4 ? c - 4 : 0); };
  const HD = Array.from({ length: 64 }, (_, i) => hillDist(i));

  // ---------------------------------------------------------------- what each mode adds to the search
  // eval(s): centipawns for the side to move. won(s): the side that has just moved has won in the mode's own way.
  // now(s): can the side to move win at once? order(s, m): extra move-ordering score.
  const MODE = {
    koth: {
      eval(s) {
        const b = s.board, wk = kingSq(b, 'w'), bk = kingSq(b, 'b');
        let wm = 0, bm = 0;
        for (let i = 0; i < 64; i++) { const p = b[i]; if (p && p[1] !== 'K' && p[1] !== 'P') { if (p[0] === 'w') wm += VAL[p[1]]; else bm += VAL[p[1]]; } }
        const t = this.walk(b, wk, 'w', bm) - this.walk(b, bk, 'b', wm);
        return Bot.evalStatic(s) + (s.turn === 'w' ? t : -t);
      },
      // The walk to the middle is worth more as the enemy pieces that could stop it leave the board. An open step onto the hill is a threat.
      walk(b, k, c, enemy) {
        const d = HD[k], near = [400, 110, 45, 15, 0][Math.min(4, d)] * (0.15 + 0.85 * Math.max(0, 1 - enemy / 5200));
        return near + (d === 1 && this.open(b, k, c) ? 160 : 0);
      },
      open(b, k, c) {
        const r = k >> 3, f = k & 7;
        for (let rr = Math.max(3, r - 1); rr <= Math.min(4, r + 1); rr++) for (let cc = Math.max(3, f - 1); cc <= Math.min(4, f + 1); cc++) {
          const t = rr * 8 + cc, p = b[t]; if (t === k || (p && (p[0] === c || p[1] === 'K'))) continue;
          const nb = b.slice(); nb[t] = c + 'K'; nb[k] = null; if (!attacked(nb, t, opp(c))) return true;
        }
        return false;
      },
      won: (s) => onHill(kingSq(s.board, opp(s.turn))),
      now(s) { const k = kingSq(s.board, s.turn); return HD[k] === 1 && this.open(s.board, k, s.turn); },
      order: (s, m) => (s.board[m.from][1] === 'K' && HD[m.to] < HD[m.from] ? 4000 : 0),
    },
  };

  // ---- crazyhouse: a piece in the hand counts about as much as one on the board, big pieces less than in standard chess, and open
  // squares around a king are worth more to the attacker the more he holds in hand
  const ON = { P: 0, N: -10, B: -30, R: -90, Q: -160, K: 0 }, HAND = [110, 320, 310, 430, 770], POWER = [1, 3, 2.5, 3.5, 6];
  const RING = Array.from({ length: 64 }, (_, i) => { const o = []; for (let r = -1; r < 2; r++) for (let c = -1; c < 2; c++) { const rr = (i >> 3) + r, cc = (i & 7) + c; if ((r || c) && rr >= 0 && rr < 8 && cc >= 0 && cc < 8) o.push(rr * 8 + cc); } return o; });
  const dist = (a, b) => Math.max(Math.abs((a >> 3) - (b >> 3)), Math.abs((a & 7) - (b & 7)));
  function gives(b, m, k, me) { // does this drop attack the king on k?
    const dr = (k >> 3) - (m.to >> 3), dc = (k & 7) - (m.to & 7), ar = Math.abs(dr), ac = Math.abs(dc), t = m.drop;
    if (t === 'N') return ar * ac === 2;
    if (t === 'P') return ac === 1 && dr === (me === 'w' ? -1 : 1);
    if (!(t !== 'B' && (!ar || !ac)) && !(t !== 'R' && ar === ac)) return false;
    const step = Math.sign(dr) * 8 + Math.sign(dc); for (let q = m.to + step; q !== k; q += step) if (b[q]) return false;
    return true;
  }
  const NEAR = { P: 14, N: 34, B: 22, R: 26, Q: 48, K: 0 };
  MODE.zh = {
    eval(s) {
      const b = s.board, k = { w: kingSq(b, 'w'), b: kingSq(b, 'b') }, t = { w: 0, b: 0 };
      for (let i = 0; i < 64; i++) { const p = b[i]; if (!p) continue; t[p[0]] += ON[p[1]]; if (dist(i, k[opp(p[0])]) <= 2) t[p[0]] += NEAR[p[1]]; }
      for (const c of 'wb') {
        const h = s.hand[c]; let pw = 0; for (let i = 0; i < 5; i++) { t[c] += h[i] * HAND[i]; pw += h[i] * POWER[i]; }
        let open = 0; for (const q of RING[k[opp(c)]]) if (!b[q]) open++;
        t[c] += Math.min(16, pw) * open * 3;
      }
      return Bot.evalStatic(s) + (s.turn === 'w' ? t.w - t.b : t.b - t.w);
    },
    won: () => false, now: () => false,
    order(s, m) { return m.drop ? (dist(m.to, kingSq(s.board, opp(s.turn))) <= 2 ? 3000 : 0) + VAL[m.drop] / 10 : 0; },
    // The search below the first move looks at every board move but only at drops that give check or land near a king, plus all of them when in check
    gen(S, s, depth, chk) {
      const l = RULES.zh.pseudo(s); if (chk) return l;
      const ok = kingSq(s.board, opp(s.turn)), mk = kingSq(s.board, s.turn), far = depth > 1 ? 2 : 1;
      return l.filter((m) => !m.drop || dist(m.to, ok) <= far || gives(s.board, m, ok, s.turn) || (depth > 1 && dist(m.to, mk) <= 1));
    },
    calm: STD.pseudo, // moves the quiet search looks at: no drops
  };

  // ---- fog of war: inside the search a position is complete (a guess at the hidden pieces, see below), and it ends when a king is taken.
  // `free`: no move is illegal for leaving the king attacked; a king that can be taken is lost on the next move, which now() sees.
  MODE.fog = {
    free: true, eval: (s) => Bot.evalStatic(s), order: () => 0,
    won: (s) => kingSq(s.board, s.turn) < 0,
    now: (s) => attacked(s.board, kingSq(s.board, opp(s.turn)), s.turn),
  };

  class Search {
    constructor(s, o) {
      this.free = !!MODE[s.v].free;
      this.v = s.v; this.M = MODE[s.v]; this.R = RULES[s.v]; this.nodes = 0; this.deadline = o.deadline; this.quiesce = o.quiesce !== false;
      this.tt = new Map(); this.kill = Array.from({ length: 80 }, () => [-1, -1]); this.hist = new Int32Array(80 * 64);
      this.seen = new Map(); (o.history || []).forEach((k) => this.seen.set(k, 1));
    }
    tick() { if ((++this.nodes & 511) === 0 && Date.now() > this.deadline) throw new Timeout(); }
    legalAfter(ns, me) { return this.free || !attacked(ns.board, kingSq(ns.board, me), ns.turn); }
    order(s, moves, tt, ply) {
      const b = s.board, k = this.kill[ply] || [-1, -1], M = this.M;
      return moves.map((m) => {
        const id = m.from * 64 + m.to, v = b[m.to] ? VAL[b[m.to][1]] : m.flag === 'ep' ? 100 : 0;
        const sc = id === tt ? 1e8 : v || m.promo ? 1e6 + v * 10 - VAL[m.drop || b[m.from][1]] / 10 + (m.promo ? 800 : 0) : id === k[0] ? 9e5 : id === k[1] ? 8e5 : this.hist[id] + M.order(s, m);
        return [m, sc];
      }).sort((a, c) => c[1] - a[1]).map((x) => x[0]);
    }
    qs(s, alpha, beta, ply, qd) {
      this.tick();
      if (this.M.won(s)) return -MATE + ply;
      if (this.M.now(s)) return MATE - ply - 1;
      const me = s.turn, chk = !this.free && attacked(s.board, kingSq(s.board, me), opp(me)); let best = -INF;
      if (!chk || qd <= -4) { best = this.M.eval(s); if (best >= beta || qd <= 0) return best; if (best > alpha) alpha = best; }
      let moves = (!chk && this.M.calm ? this.M.calm : this.R.pseudo)(s), n = 0;
      if (!chk) moves = moves.filter((m) => s.board[m.to] || m.flag === 'ep' || m.promo === 'Q');
      for (const m of this.order(s, moves, -1, ply)) {
        const ns = this.R.apply(s, m); if (!this.legalAfter(ns, me)) continue;
        n++;
        const v = -this.qs(ns, -beta, -alpha, ply + 1, qd - 1);
        if (v > best) best = v; if (v > alpha) alpha = v; if (alpha >= beta) break;
      }
      return chk && !n ? -MATE + ply : best;
    }
    node(s, depth, alpha, beta, ply, canNull) {
      this.tick();
      if (this.M.won(s)) return -MATE + ply;
      if (this.M.now(s)) return MATE - ply - 1;
      if (this.R.fifty && s.half >= 100) return 0;
      const me = s.turn, chk = !this.free && attacked(s.board, kingSq(s.board, me), opp(me));
      if (chk && ply < 24) depth++;
      if (depth <= 0) return this.quiesce ? this.qs(s, alpha, beta, ply, 4) : this.M.eval(s);
      const [h1, h2] = this.R.hash(s); if (this.seen.get(h1)) return 0;
      const e = this.tt.get(h1); let tt = -1;
      if (e && e.h2 === h2) {
        tt = e.id;
        if (e.depth >= depth && Math.abs(e.score) < MATE - 1000 && (e.flag === 0 || (e.flag === 1 && e.score >= beta) || (e.flag === 2 && e.score <= alpha))) return e.score;
      }
      this.seen.set(h1, 1);
      try {
        if (canNull && !chk && depth >= 3 && beta < MATE - 1000 && this.M.eval(s) >= beta) {
          const ns = Object.assign({}, s, { turn: opp(me), ep: -1, half: (s.half || 0) + 1 });
          const v = -this.node(ns, depth - 3, -beta, -beta + 1, ply + 1, false); if (v >= beta && v < MATE - 1000) return v;
        }
        const a0 = alpha; let best = -INF, bid = -1, n = 0;
        const list = this.M.gen ? this.M.gen(this, s, depth, chk) : this.R.pseudo(s);
        for (const m of this.order(s, list, tt, ply)) {
          const ns = this.R.apply(s, m); if (!this.legalAfter(ns, me)) continue;
          n++;
          const calm = !s.board[m.to] && !m.promo && m.flag !== 'ep'; let v;
          if (n > 4 && depth >= 3 && calm && !chk) {
            v = -this.node(ns, depth - 2, -alpha - 1, -alpha, ply + 1, true);
            if (v > alpha) v = -this.node(ns, depth - 1, -beta, -alpha, ply + 1, true);
          } else v = -this.node(ns, depth - 1, -beta, -alpha, ply + 1, true);
          const id = m.from * 64 + m.to;
          if (v > best) { best = v; bid = id; }
          if (v > alpha) alpha = v;
          if (alpha >= beta) { if (calm) { const k = this.kill[ply]; if (k && k[0] !== id) { k[1] = k[0]; k[0] = id; } this.hist[id] += depth * depth; } break; }
        }
        if (!n) return chk ? -MATE + ply : this.M.gen && this.R.legal(s).length ? this.M.eval(s) : 0;
        this.tt.set(h1, { h2, depth, score: best, flag: best <= a0 ? 2 : best >= beta ? 1 : 0, id: bid });
        return best;
      } finally { this.seen.delete(h1); }
    }
    // every move with its score; exact for moves within `margin` of the best one, an upper bound for the rest
    root(s, moves, depth, margin) {
      const out = []; let best = -INF; const h = this.R.hash(s)[0], had = this.seen.get(h); this.seen.set(h, 1);
      try {
        for (const m of moves) {
          const lo = best === -INF ? -INF : best - margin, v = -this.node(this.R.apply(s, m), depth - 1, -INF, -lo, 1, true);
          out.push({ move: m, score: v }); if (v > best) best = v;
        }
      } finally { if (!had) this.seen.delete(h); }
      return out.sort((a, b) => b.score - a.score);
    }
  }

  function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  const any = (l) => l[Math.floor(Math.random() * l.length)];
  const wins = (s, m) => { const st = Chess.status(Chess.apply(s, m)); return st === 'hill' || st === 'checkmate'; };

  // The scored moves of the last finished depth, best first. Depth 1 is always finished, whatever the clock says: a slow phone may make
  // a bot look less far ahead, but it never moves without having looked.
  function rank(s, o) {
    let rs = Chess.legal(s).map((m) => ({ move: m, score: 0 })), depth = 0;
    const S = new Search(s, o);
    for (let d = 1; d <= o.depth; d++) {
      S.deadline = d === 1 ? INF * 1e6 : o.deadline;
      try { rs = S.root(s, rs.map((r) => r.move), d, o.margin || 0); depth = d; } catch (e) { if (e instanceof Timeout) break; throw e; }
      if (Math.abs(rs[0].score) > MATE - 1000 && d >= MATE - Math.abs(rs[0].score)) break;
    }
    return { rs, depth };
  }

  // same call as Bot.choose: choose(state, profile, { history, ply, time, fixed })
  function choose(s, p, o) {
    p = p || {}; o = o || {};
    if (p.modes) p = Object.assign({}, p, p.modes, p.blunder == null ? null : { blunder: p.blunder });
    if (s.v === 'fog') return chooseFog(s, p, o);
    const moves = Chess.legal(s); if (moves.length < 2) return moves[0] || null;
    if (p.blunder && Math.random() < p.blunder) { const l = moves.filter((m) => !wins(s, m)); return any(l.length ? l : moves); } // a random move, but never a win by accident
    // A win on the spot is taken before any timed search. Weak bots miss it only by the chance above (`blunder`), never by running out of time.
    const win = moves.find((m) => wins(s, m)); if (win) return win;
    const sigma = p.sigma || (o.ply != null && o.ply < 8 ? 18 : 0); // a little variety in the opening
    const time = o.fixed ? INF * 1e6 : Math.min(p.time || CAP, o.time || INF); // fixed: no time limit, only the depth (tests)
    const { rs } = rank(s, { deadline: Date.now() + time, history: o.history, quiesce: p.quiesce, depth: p.depth || 2, margin: sigma * 3 });
    let pick = rs[0], pv = -INF;
    for (const r of rs) { const v = r.score + gauss() * sigma; if (v > pv) { pv = v; pick = r; } }
    return pick.move;
  }
  // how the side `c` stands, in centipawns (its decision on a draw offer)
  function judge(s, c) {
    if (s.v === 'fog') return judgeFog(s, c);
    const { rs } = rank(s, { deadline: Date.now() + 250, depth: 2 }), v = rs.length ? rs[0].score : 0; return s.turn === c ? v : -v;
  }

  // ---------------------------------------------------------------- fog of war: decide from the bot's own view only
  // choose() gets Variants.fogView(): what the bot sees now and has seen, and what it took. A full position is cut down to that first, so
  // nothing below can read a hidden piece. The bot follows what it saw (follow), fills the dark squares with likely places for the pieces it
  // does not see (guess), a few times over, and plays the move that does best on average over these guesses.
  const FULL = { P: 8, N: 2, B: 2, R: 2, Q: 1, K: 1 }, LOSS = 2500; // LOSS: what a taken king counts in one guess, from how the bot stands there
  const viewOf = (s, me) => (s.hid ? s : Variants.fogView([s], [], me || s.turn));
  const pull = (l) => l.splice(Math.floor(Math.random() * l.length), 1)[0];
  const reach = (t, a, b, me) => { // could an enemy piece t go from a to b in one move, on an empty board? (pawns: captures)
    const dr = (b >> 3) - (a >> 3), dc = (b & 7) - (a & 7), r = Math.abs(dr), c = Math.abs(dc);
    return t === 'N' ? r * c === 2 : t === 'K' ? Math.max(r, c) === 1 : t === 'P' ? c === 1 && dr === (me === 'w' ? 1 : -1) : (t !== 'B' && (!r || !c)) || (t !== 'R' && r === c);
  };
  // g: square -> enemy piece last known there; age: enemy moves since it was seen; pool: pieces whose square is not known
  function follow(k) {
    const me = k.eyes, en = opp(me), g = Array(64).fill(null), age = new Uint16Array(64), pool = [], past = k.past || [];
    const nearest = (sq, ok) => { let best = -1, bd = 99; for (let i = 0; i < 64; i++) if (g[i] && ok(i)) { const d = dist(i, sq); if (d < bd) { bd = d; best = i; } } return best; };
    const put = (sq, t) => { g[sq] = t; age[sq] = 0; };
    if (k.usual) for (let c = 0; c < 8; c++) { put((en === 'w' ? 56 : 0) + c, 'RNBQKBNR'[c]); put((en === 'w' ? 48 : 8) + c, 'P'); }
    else for (const t of 'PNBRQK') for (let i = 0; i < FULL[t]; i++) pool.push(t);
    let before = null;
    for (const p of past) {
      if (p.took >= 0) { if (!g[p.took]) { const i = pool.indexOf('P'); if (i >= 0) pool.splice(i, 1); } g[p.took] = null; }
      else if (p.mine === false) for (let i = 0; i < 64; i++) if (g[i]) age[i]++;
      const fresh = [];
      for (let i = 0; i < 64; i++) { const c = p.see[i], t = c > 'a' ? c.toUpperCase() : null; if (c === '?') continue; if (t && t === g[i]) { age[i] = 0; continue; } if (g[i]) { pool.push(g[i]); g[i] = null; } if (t) fresh.push([i, t]); }
      const hidden = (i) => p.see[i] === '?';
      for (const [i, t] of fresh) {
        const q = pool.indexOf(t); if (q >= 0) pool.splice(q, 1);
        else { let n = nearest(i, (j) => g[j] === t && hidden(j) && reach(t, j, i, me)); if (n < 0) n = nearest(i, (j) => g[j] === t && hidden(j)); if (n < 0) n = nearest(i, (j) => g[j] === 'P' && hidden(j)); if (n >= 0) g[n] = null; else { const w = pool.indexOf('P'); if (w >= 0) pool.splice(w, 1); } }
        put(i, t);
      }
      if (before && p.mine === false) for (let i = 0; i < 64; i++) if (before[i] >= 'A' && before[i] <= 'Z' && p.see[i] === '?') { // a piece was lost on a square that is dark now: something stands there
        let n = -1; for (const t of 'PNBRQK') { n = nearest(i, (j) => g[j] === t && hidden(j) && reach(t, j, i, me)); if (n >= 0) break; }
        if (n >= 0) { const t = g[n]; g[n] = null; put(i, t); } else { const q = pool.findIndex((t) => t !== 'K'); if (q >= 0) put(i, pool.splice(q, 1)[0]); }
      }
      before = p.see;
    }
    return { g, age, pool };
  }
  // squares that the view itself settles: `must` hold an enemy piece (a pawn cannot step there), `never` do not (a pawn could capture there)
  function settled(k) {
    const me = k.eyes, d = me === 'w' ? -8 : 8, must = [], never = new Uint8Array(64);
    for (let i = 0; i < 64; i++) {
      if (!k.hid[i]) never[i] = 1;
      if (k.board[i] !== me + 'P' || i + d < 0 || i + d > 63) continue;
      if (k.hid[i + d]) must.push(i + d); else if (!k.board[i + d] && (i >> 3) === (me === 'w' ? 6 : 1) && k.hid[i + 2 * d]) must.push(i + 2 * d);
      for (const c of [-1, 1]) if ((i & 7) + c >= 0 && (i & 7) + c < 8 && k.hid[i + d + c]) never[i + d + c] = 1;
    }
    return { must, never };
  }
  // one complete position that fits the view
  function guess(k, f, set) {
    const me = k.eyes, en = opp(me), b = k.board.slice(), g = f.g.slice(), pool = f.pool.slice(), { must, never } = set, down = en === 'w' ? -8 : 8;
    for (let i = 0; i < 64; i++) if (!k.hid[i]) g[i] = null; else if (g[i] && never[i]) { pool.push(g[i]); g[i] = null; }
    const free = (i) => k.hid[i] && !never[i] && !g[i], okFor = (t, i) => free(i) && (t !== 'P' || (i > 7 && i < 56));
    for (const m of must) if (!g[m]) { // the nearest piece that could be the one in the way
      let n = -1, bd = 99; for (let i = 0; i < 64; i++) if (g[i] && !must.includes(i) && (g[i] !== 'P' || (m > 7 && m < 56))) { const d = dist(i, m) + (g[i] === 'P' && (i & 7) !== (m & 7) ? 2 : 0) + (g[i] === 'K' ? 3 : 0) + Math.random(); if (d < bd) { bd = d; n = i; } }
      if (n >= 0) { g[m] = g[n]; g[n] = null; } else { const q = pool.findIndex((t) => t !== 'P' || (m > 7 && m < 56)); g[m] = q >= 0 ? pool.splice(q, 1)[0] : 'N'; }
    }
    for (let i = 0; i < 64; i++) { // pieces not seen for a while may have moved
      const t = g[i]; if (!t || must.includes(i) || Math.random() > Math.min(0.6, f.age[i] * (t === 'P' ? 0.03 : t === 'K' ? 0.05 : 0.08))) continue;
      const to = []; for (let j = 0; j < 64; j++) if (okFor(t, j) && (t === 'P' ? j === i + down || (j === i + 2 * down && (i >> 3) === (en === 'w' ? 6 : 1)) : reach(t, i, j, me))) to.push(j);
      if (to.length) { g[any(to)] = t; g[i] = null; }
    }
    pool.sort((a) => (a === 'K' ? -1 : 1));
    for (const t of pool) { const to = []; for (let j = 0; j < 64; j++) if (okFor(t, j)) to.push(j); if (to.length) g[pull(to)] = t; }
    for (let i = 0; i < 64; i++) if (g[i]) b[i] = en + g[i];
    if (kingSq(b, en) < 0) { let i = g.findIndex((t, j) => t && t !== 'K' && !must.includes(j)); if (i < 0) i = b.findIndex((p, j) => !p && !k.hid[j]); if (i < 0) i = b.indexOf(null); b[i] = en + 'K'; }
    return { board: b, turn: k.turn, castle: k.castle, ep: k.ep, half: 0, v: 'fog' };
  }
  function chooseFog(s, p, o) {
    const k = viewOf(s), moves = RULES.fog.legal(k), kingAt = opp(k.eyes) + 'K'; if (moves.length < 2) return moves[0] || null;
    const takes = moves.find((m) => k.board[m.to] === kingAt);
    if (p.blunder && Math.random() < p.blunder) { const l = moves.filter((m) => k.board[m.to] !== kingAt); return any(l.length ? l : moves); }
    if (takes) return takes; // before any timed search: a king in view is never missed for lack of time
    const f = follow(k), set = settled(k), depth = Math.min(p.depth || 2, 4), n = [2, 5, 8, 12][depth - 1], all = Array.from({ length: n }, () => guess(k, f, set));
    const end = Date.now() + (o.fixed ? INF * 1e6 : Math.min(p.time || CAP, o.time || INF)), S = new Search(all[0], { deadline: 0, quiesce: p.quiesce });
    const look = moves.map((m) => { const x = Variants.mask(RULES.fog.apply(all[0], m), k.eyes).hid; let c = 0; for (let i = 0; i < 64; i++) if (!x[i]) c++; return c * 3; }); // a move that lights up more squares is worth a little
    let score = null;
    for (let d = 1; d <= depth; d++) {
      const sum = moves.map(() => 0); let done = 0;
      try {
        for (const g of all) {
          S.deadline = d === 1 && done < 2 ? INF * 1e6 : end; // two guesses are always looked at, however slow the phone is
          const now = Bot.evalStatic(g), l = moves.map((m) => Math.max(-LOSS, Math.min(LOSS, -S.node(RULES.fog.apply(g, m), d - 1, -now - LOSS, -now + LOSS, 1, true) - now)));
          l.forEach((v, i) => { sum[i] += v; }); done++;
        }
      } catch (e) { if (!(e instanceof Timeout)) throw e; S.seen.clear(); }
      if (done === n || !score) score = sum.map((v) => v / done);
      if (done < n) break;
    }
    const sigma = p.sigma || (o.ply != null && o.ply < 8 ? 18 : 0); let pick = moves[0], pv = -INF;
    moves.forEach((m, i) => { const v = score[i] + look[i] + gauss() * sigma; if (v > pv) { pv = v; pick = m; } });
    return pick;
  }
  function judgeFog(s, c) { // the average over a few guesses, from c's view
    const k = viewOf(s, c), f = follow(k), set = settled(k); let t = 0;
    for (let i = 0; i < 6; i++) { const g = guess(k, f, set), S = new Search(g, { deadline: INF * 1e6 }), v = Math.max(-LOSS, Math.min(LOSS, S.qs(g, -INF, INF, 0, 4))); t += g.turn === c ? v : -v; }
    return t / 6;
  }

  const std = Bot.choose; Bot.choose = (s, p, o) => (s && s.v ? choose(s, p, o) : std(s, p, o));
  const api = { choose, rank, judge, follow, settled, guess, MODE, Search, MATE };
  if (typeof module !== 'undefined') module.exports = api; else root.VariantBot = api;
})(this);
