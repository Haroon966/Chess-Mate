// Bot search: iterative deepening alpha-beta, Zobrist transposition table, killer/history ordering,
// null-move pruning, check extension, quiescence, piece-square evaluation. Browser (global Bot), worker, Node.
(function (root) {
  const Chess = root.Chess || (typeof require !== 'undefined' ? require('./engine.js') : null);
  const { legal, pseudo, apply, attacked, kingSq, opp } = Chess;
  const INF = 1e9, MATE = 99000;
  const VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };

  // ---- piece-square tables (white's view, row 0 = rank 8) — "Simplified Evaluation Function" ----
  const PST = {
    P: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
    N: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
    B: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
    R: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
    Q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
    K: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
    KE: [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50],
  };

  // static evaluation, centipawns, from the side to move's view
  function evaluate(s) {
    const b = s.board; let mat = 0, wB = 0, bB = 0, sc = 0;
    for (let i = 0; i < 64; i++) { const p = b[i]; if (p && p[1] !== 'K' && p[1] !== 'P') mat += VAL[p[1]]; }
    const end = mat <= 2600;
    for (let i = 0; i < 64; i++) {
      const p = b[i]; if (!p) continue;
      const t = p[1], w = p[0] === 'w', idx = w ? i : i ^ 56;
      let v = VAL[t] + (t === 'K' ? (end ? PST.KE[idx] : PST.K[idx]) : PST[t][idx]);
      if (t === 'B') { if (w) wB++; else bB++; }
      if (t === 'P') { // passed pawn bonus
        const c = i & 7, r = i >> 3; let passed = true;
        for (let rr = w ? r - 1 : r + 1; rr >= 0 && rr < 8 && passed; rr += w ? -1 : 1)
          for (let cc = Math.max(0, c - 1); cc <= Math.min(7, c + 1); cc++) if (b[rr * 8 + cc] === (w ? 'bP' : 'wP')) { passed = false; break; }
        if (passed) v += 10 + (w ? 6 - r : r - 1) * 8;
      }
      sc += w ? v : -v;
    }
    if (wB >= 2) sc += 30; if (bB >= 2) sc -= 30;
    return s.turn === 'w' ? sc : -sc;
  }

  // ---- playing styles (personality bots, personas.js) ----
  // Only used when profile.style is set; without it the search calls plain evaluate() and nothing here runs.
  // st = weights, all optional (0/absent = off). Every term is from the bot's own side (`me`), so it is a fixed function
  // of the position and safe inside negamax:
  //   mat      material scale (1 = normal; <1 = happy to sacrifice)     pawnOpen  pawn value scale while most pieces are on (gambits)
  //   kingAtk  own pieces close to the enemy king (per piece, Q x2)     storm     own pawns advancing on the enemy king's files
  //   shield   own pawns in front of own king / enemy pieces near it    guard     own minor/rook pieces kept near own king
  //   closed   locked pawn pairs (closed positions)                     trade     fewer pieces on the board (when not behind); <0 avoids trades
  //   endKing  centralised own king in the endgame                      push      every own pawn step forward    passed  own passed pawns
  //   develop  own minors off the back rank + castled king in the opening
  //   knights / bishops  fondness for that piece (cp per own piece, plus a little for each step forward)
  //   noDraw   (search) a repetition counts as this many cp against the bot, so it plays on instead of repeating
  //   root-only (choose): aggr  bonus for checks / captures among near-equal moves; trap  prefer moves whose replies often lose
  function styleTerm(b, me, st) {
    let mk = -1, ok = -1, matMe = 0, matOp = 0, pMe = 0, pOp = 0;
    for (let i = 0; i < 64; i++) {
      const p = b[i]; if (!p) continue;
      const mine = p[0] === me, t = p[1];
      if (t === 'K') { if (mine) mk = i; else ok = i; } else if (t === 'P') { if (mine) pMe++; else pOp++; } else if (mine) matMe += VAL[t]; else matOp += VAL[t];
    }
    if (mk < 0 || ok < 0) return 0;
    const np = matMe + matOp, end = np <= 2600, open = np >= 5000, w = me === 'w', fwd = w ? -1 : 1;
    const mkr = mk >> 3, mkc = mk & 7, okr = ok >> 3, okc = ok & 7;
    let T = 0;
    if (st.mat != null && st.mat !== 1) T += (st.mat - 1) * (matMe - matOp + (pMe - pOp) * 100);
    if (st.pawnOpen != null && open) T += (st.pawnOpen - 1) * (pMe - pOp) * 100;
    if (st.trade && (st.trade < 0 || matMe + pMe * 100 >= matOp + pOp * 100 - 50)) T += st.trade * (6400 - np) / 100;
    if (st.endKing && end) T += st.endKing * (3.5 - Math.max(Math.abs(mkr - 3.5), Math.abs(mkc - 3.5))) * 4;
    if (st.develop && open && mkr === (w ? 7 : 0) && (mkc >= 6 || mkc <= 2)) T += st.develop * 2;
    for (let i = 0; i < 64; i++) {
      const p = b[i]; if (!p) continue;
      const t = p[1], r = i >> 3, c = i & 7;
      if (p[0] !== me) {
        if (st.shield && t !== 'P' && t !== 'K' && !end && Math.max(Math.abs(r - mkr), Math.abs(c - mkc)) <= 2) T -= st.shield * (t === 'Q' ? 2 : 1);
        continue;
      }
      if (t === 'P') {
        const adv = w ? 6 - r : r - 1;
        if (st.push) T += st.push * adv;
        if (st.storm && !end && Math.abs(c - okc) <= 1) T += st.storm * adv;
        if (st.shield && !end && Math.abs(c - mkc) <= 1 && (r === mkr + fwd || r === mkr + 2 * fwd)) T += st.shield;
        if (st.closed && r + fwd >= 0 && r + fwd < 8 && b[(r + fwd) * 8 + c] === (w ? 'bP' : 'wP')) T += st.closed;
        if (st.passed) {
          let passed = true;
          for (let rr = r + fwd; rr >= 0 && rr < 8 && passed; rr += fwd)
            for (let cc = Math.max(0, c - 1); cc <= Math.min(7, c + 1); cc++) if (b[rr * 8 + cc] === (w ? 'bP' : 'wP')) { passed = false; break; }
          if (passed) T += st.passed * (adv + 1);
        }
      } else if (t !== 'K') {
        if (st.kingAtk && !end) { const d = Math.max(Math.abs(r - okr), Math.abs(c - okc)); if (d <= 4) T += st.kingAtk * (5 - d) * (t === 'Q' ? 2 : 1); }
        if (st.guard && t !== 'Q' && Math.max(Math.abs(r - mkr), Math.abs(c - mkc)) <= 2) T += st.guard;
        if (st.develop && open && (t === 'N' || t === 'B') && r !== (w ? 7 : 0)) T += st.develop;
        if (st.knights && t === 'N') T += st.knights + (w ? 7 - r : r) * st.knights / 6;
        if (st.bishops && t === 'B') T += st.bishops;
      }
    }
    return Math.round(T);
  }
  // evaluate() plus the style terms, side-to-move view (what the search uses for a styled bot)
  function evalStyled(s, style, me) { const t = styleTerm(s.board, me, style); return evaluate(s) + (s.turn === me ? t : -t); }

  // ---- Zobrist ----
  let seed = 0x9e3779b9;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
  const PCI = { wP: 0, wN: 1, wB: 2, wR: 3, wQ: 4, wK: 5, bP: 6, bN: 7, bB: 8, bR: 9, bQ: 10, bK: 11 };
  const Z = new Uint32Array(64 * 12 * 2), ZT = [rnd(), rnd()], ZC = Array.from({ length: 4 }, () => [rnd(), rnd()]), ZE = Array.from({ length: 8 }, () => [rnd(), rnd()]);
  for (let i = 0; i < Z.length; i++) Z[i] = rnd();
  function hash(s) {
    let h1 = 0, h2 = 0; const b = s.board;
    for (let i = 0; i < 64; i++) { const p = b[i]; if (p) { const k = (i * 12 + PCI[p]) * 2; h1 ^= Z[k]; h2 ^= Z[k + 1]; } }
    if (s.turn === 'b') { h1 ^= ZT[0]; h2 ^= ZT[1]; }
    const c = s.castle; [c.wK, c.wQ, c.bK, c.bQ].forEach((f, i) => { if (f) { h1 ^= ZC[i][0]; h2 ^= ZC[i][1]; } });
    if (s.ep >= 0) { // en-passant square only counts when a pawn of the side to move can actually capture (FIDE repetition rule)
      const er = s.ep >> 3, ec = s.ep & 7, pr = s.turn === 'w' ? er + 1 : er - 1, mp = s.turn + 'P';
      if ((ec > 0 && b[pr * 8 + ec - 1] === mp) || (ec < 7 && b[pr * 8 + ec + 1] === mp)) { h1 ^= ZE[ec][0]; h2 ^= ZE[ec][1]; }
    }
    return [h1 >>> 0, h2 >>> 0];
  }

  const toTT = (v, ply) => (v > MATE - 1000 ? v + ply : v < -MATE + 1000 ? v - ply : v);
  const fromTT = (v, ply) => (v > MATE - 1000 ? v - ply : v < -MATE + 1000 ? v + ply : v);
  class Timeout extends Error {}

  // ---- what a bot overlooks (profile.eyes, human mistakes) ----
  // A person does not play random moves: they miss a move, usually the opponent's reply, and play something sensible that this
  // move refutes. So a bot with `eyes` searches normally, but moves that are hard to see may be missing from its search.
  // How hard a move is to see: 0.4 for a plain capture, more for a long line, a diagonal, a knight, a backward move, a move
  // without a capture, a line that just opened or a piece that just lost its guard; less for a big prize, a check or a move
  // against the piece that just moved. Many pieces on the board make everything harder.
  //   eyes: see     a move this hard is seen half of the time (higher = better player)
  //         far, diag, knight, still   extra difficulty for long lines, diagonals, knight moves, moves that take nothing (the
  //                 bot's own weak spots, may be negative)
  //         own     how much easier the bot's own chances are to see than the opponent's (default 0.5)
  //         greed   0..1: share of a captured piece's value added to a capture's score
  //         count   how many captures in a row the bot follows at the end of a line (default 4)
  //         end     extra noise in endgames (1 = as elsewhere)
  function hardness(b, m, col, e) {
    const t = b[m.from][1], v = m.flag === 'ep' ? 'P' : b[m.to] ? b[m.to][1] : '';
    const dr = (m.to >> 3) - (m.from >> 3), dc = (m.to & 7) - (m.from & 7), dist = Math.max(Math.abs(dr), Math.abs(dc));
    let h = v || m.promo ? 0.4 : 1.5 + (e.still || 0);
    if (t === 'N') h += 0.35 + (e.knight || 0);
    else if (t === 'B' || t === 'R' || t === 'Q') {
      if (dist > 2) h += (dist - 2) * (0.22 + (e.far || 0));
      if (dr && dc) h += 0.25 + (e.diag || 0);
    }
    if (t !== 'P' && t !== 'K' && (col === 'w' ? dr > 0 : dr < 0)) h += 0.4;
    if (v === 'Q') h -= 0.9; else if (v === 'R') h -= 0.4; else if (v === 'P') h += 0.35;
    if (t === 'P' && v) h -= 0.4;
    if (v && dist <= 2) h -= 0.5; // right next to it
    if (m.flag === 'ep') h += 0.6;
    if (m.promo) h -= m.promo === 'Q' ? 0.3 : -1;
    return h;
  }
  // a move from nearby: a pawn or knight, or any piece at most two squares away
  const close = (b, m) => b[m.from][1] === 'N' || Math.max(Math.abs((m.from >> 3) - (m.to >> 3)), Math.abs((m.from & 7) - (m.to & 7))) <= 2;
  const castles = (m) => m.flag === 'castleK' || m.flag === 'castleQ';
  // is square x strictly between a and b on a line?
  function between(a, b, x) {
    const dr = (b >> 3) - (a >> 3), dc = (b & 7) - (a & 7), n = Math.max(Math.abs(dr), Math.abs(dc));
    if (n < 2 || (dr && dc && Math.abs(dr) !== Math.abs(dc))) return false;
    for (let k = 1, st = (dr / n) * 8 + dc / n; k < n; k++) if (a + st * k === x) return true;
    return false;
  }
  // the eyes for one turn: which moves are seen is drawn once per turn, so a threat that is overlooked is overlooked in every line
  class Sight {
    constructor(s, eyes) {
      this.e = eyes; this.root = s; this.me = s.turn; this.salt = Math.floor(Math.random() * 4294967296) >>> 0;
      let n = 0; for (let i = 0; i < 64; i++) if (s.board[i]) n++;
      this.load = Math.max(0, Math.min(1, (n - 8) / 20)) * 0.4; // crowded board: harder; few pieces: easier
    }
    draw(m) { let x = (this.salt ^ (m.from * 64 + m.to + 1) * 0x9e3779b1) >>> 0; x = Math.imul(x ^ x >>> 16, 0x45d9f3b); x = Math.imul(x ^ x >>> 16, 0x45d9f3b); return ((x ^ x >>> 16) >>> 0) / 4294967296; }
    chance(h) { return 1 / (1 + Math.exp((h - this.e.see) * 2.2)); }
    // does the bot see the opponent's move m in position b? last = the bot's own move that led to b (first reply only)
    reply(b, m, last) {
      if (b[m.to] && b[m.to][1] === 'Q' && close(b, m)) return true; // nobody leaves the queen next to an attacker without noticing
      let h = hardness(b, m, opp(this.me), this.e) + this.load;
      if (last) {
        if (m.to === last.to) { // taking the piece that just moved: people check the squares around it first, so only long lines are missed
          if (close(b, m)) return true;
          h -= 0.8;
        } else if (between(m.from, m.to, last.from)) h += 0.7;
        else if (b[m.to] && !attacked(b, m.to, this.me) && Chess.attackersOf(this.root.board, m.to, this.me).some((a) => a.sq === last.from)) h += 0.6;
      }
      return this.draw(m) < this.chance(h);
    }
    // the moves the bot thinks about for itself. Own chances are easier to see than the opponent's; answers to check are all seen.
    own(s, moves) {
      if (Chess.inCheck(s)) return moves;
      const b = s.board, last = moves.map((m) => {
        if (b[m.to] && b[m.to][1] === 'Q' && close(b, m)) return { m, h: 0, ok: true };
        const h = hardness(b, m, this.me, this.e) + this.load - (this.e.own == null ? 0.5 : this.e.own), take = b[m.to] || m.flag === 'ep' || m.promo;
        return { m, h, ok: this.draw(m) < (take ? this.chance(h) : Math.max(castles(m) ? 1 : 0.7, this.chance(h))) };
      });
      const seen = last.filter((x) => x.ok);
      if (seen.length < 4) return last.sort((x, y) => (y.ok - x.ok) || x.h - y.h).slice(0, 4).map((x) => x.m);
      return seen.map((x) => x.m);
    }
  }

  class Searcher {
    constructor(opts) {
      this.tt = new Map(); this.nodes = 0; this.deadline = opts.deadline || Infinity; this.quiesce = opts.quiesce !== false;
      this.killers = Array.from({ length: 64 }, () => [null, null]); this.hist = new Int32Array(64 * 64);
      this.path = []; this.seen = new Map(); // hashes of the game so far (repetition)
      const st = opts.style, me = opts.me; // personality style: static eval gains style terms; no style = plain evaluate()
      this.ev = st ? (s) => evalStyled(s, st, me) : evaluate;
      this.sight = opts.sight || null; this.me = me; this.last = null; this.qd = (opts.sight && opts.sight.e.count) || 4;
      this.noDraw = (st && st.noDraw) || 0;
      (opts.history || []).forEach((k) => this.seen.set(k, (this.seen.get(k) || 0) + 1));
    }
    tick() { if ((++this.nodes & 2047) === 0 && Date.now() > this.deadline) throw new Timeout(); }
    order(s, moves, ttMove, ply) {
      const b = s.board, k = this.killers[ply] || [null, null];
      return moves.map((m) => {
        let sc = 0;
        const v = b[m.to] ? VAL[b[m.to][1]] : m.flag === 'ep' ? 100 : 0;
        if (ttMove && m.from === ttMove.from && m.to === ttMove.to && m.promo === ttMove.promo) sc = 1e7;
        else if (v || m.promo) sc = 1e6 + v * 10 - VAL[b[m.from][1]] / 10 + (m.promo ? 800 : 0);
        else if (k[0] && k[0].from === m.from && k[0].to === m.to) sc = 9e5;
        else if (k[1] && k[1].from === m.from && k[1].to === m.to) sc = 8e5;
        else sc = this.hist[m.from * 64 + m.to];
        return [m, sc];
      }).sort((a, c) => c[1] - a[1]).map((x) => x[0]);
    }
    qs(s, alpha, beta, ply, qd) {
      this.tick();
      const chk = attacked(s.board, kingSq(s.board, s.turn), opp(s.turn));
      let best;
      if (chk) { best = -INF; } else {
        best = this.ev(s);
        if (best >= beta || qd <= 0) return best;
        if (best > alpha) alpha = best;
      }
      const me = s.turn; let n = 0;
      let moves = pseudo(s);
      if (!chk) moves = moves.filter((m) => s.board[m.to] || m.flag === 'ep' || m.promo);
      for (const m of this.order(s, moves, null, ply)) {
        if (!chk && !m.promo && s.board[m.to] && best + VAL[s.board[m.to][1]] + 200 < alpha) continue; // delta pruning
        const ns = apply(s, m);
        if (attacked(ns.board, kingSq(ns.board, me), ns.turn)) continue;
        n++;
        if (this.sight && me !== this.me && !this.sight.reply(s.board, m, ply === 1 ? this.last : null)) continue;
        const v = -this.qs(ns, -beta, -alpha, ply + 1, qd - 1);
        if (v > best) best = v;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      if (chk && !n) return -MATE + ply;
      return best === -INF ? this.ev(s) : best; // in check and no answer seen
    }
    search(s, depth, alpha, beta, ply, canNull) {
      this.tick();
      if ((s.half || 0) >= 100) return 0;
      const [h1, h2] = hash(s), key = h1;
      if (ply > 0) { // repetition: a position already on the path or in the game counts as a draw
        if (this.seen.get(h1)) return this.noDraw ? (s.turn === this.me ? -this.noDraw : this.noDraw) : 0;
      }
      const me = s.turn, chk = attacked(s.board, kingSq(s.board, me), opp(me));
      if (chk) depth++;
      if (depth <= 0) return this.quiesce ? this.qs(s, alpha, beta, ply, this.qd) : this.ev(s);
      const e = this.tt.get(key); let ttMove = null;
      if (e && e.h2 === h2) {
        ttMove = e.move;
        if (e.depth >= depth && ply > 0) {
          const es = fromTT(e.score, ply); // mate scores are stored relative to the node, not the root
          if (e.flag === 0) return es; if (e.flag === 1 && es >= beta) return es; if (e.flag === 2 && es <= alpha) return es;
        }
      }
      // null move
      if (canNull && !chk && depth >= 3 && beta < MATE - 1000) {
        let np = 0; for (let i = 0; i < 64; i++) { const p = s.board[i]; if (p && p[0] === me && p[1] !== 'K' && p[1] !== 'P') np++; }
        if (np) {
          const ns = { board: s.board, turn: opp(me), castle: s.castle, ep: -1, half: (s.half || 0) + 1 };
          this.seen.set(h1, (this.seen.get(h1) || 0) + 1);
          let v; try { v = -this.search(ns, depth - 3, -beta, -beta + 1, ply + 1, false); } finally { this.seen.set(h1, this.seen.get(h1) - 1); }
          if (v >= beta) return v;
        }
      }
      const a0 = alpha; let best = -INF, bm = null, n = 0;
      this.seen.set(h1, (this.seen.get(h1) || 0) + 1);
      try {
        const moves = this.order(s, pseudo(s), ttMove, ply);
        for (const m of moves) {
          const ns = apply(s, m);
          if (attacked(ns.board, kingSq(ns.board, me), ns.turn)) continue;
          n++;
          if (this.sight && me !== this.me && !this.sight.reply(s.board, m, ply === 1 ? this.last : null)) continue;
          let v;
          const quiet = !s.board[m.to] && !m.promo && m.flag !== 'ep';
          if (n > 4 && depth >= 3 && quiet && !chk) { // late-move reduction
            v = -this.search(ns, depth - 2, -alpha - 1, -alpha, ply + 1, true);
            if (v > alpha) v = -this.search(ns, depth - 1, -beta, -alpha, ply + 1, true);
          } else v = -this.search(ns, depth - 1, -beta, -alpha, ply + 1, true);
          if (v > best) { best = v; bm = m; }
          if (best > alpha) alpha = best;
          if (alpha >= beta) {
            if (quiet) { const k = this.killers[ply]; if (k && !(k[0] && k[0].from === m.from && k[0].to === m.to)) { k[1] = k[0]; k[0] = m; } this.hist[m.from * 64 + m.to] += depth * depth; }
            break;
          }
        }
      } finally { this.seen.set(h1, this.seen.get(h1) - 1); }
      if (!n) return chk ? -MATE + ply : 0;
      if (best === -INF) return this.ev(s); // the bot sees no reply at all: it judges the position as it stands
      this.tt.set(key, { h2, depth, score: toTT(best, ply), flag: best <= a0 ? 2 : best >= beta ? 1 : 0, move: bm });
      return best;
    }
    // root: score every legal move (exact unless pruned) at a fixed depth. Returns [{move, score}] best first.
    rootScores(s, depth, full, exclude) {
      const ex = exclude || [];
      const moves = this.order(s, legal(s).filter((m) => !ex.some((x) => same(x, m))), (this.tt.get(hash(s)[0]) || {}).move, 0), out = [];
      let alpha = -INF; const h = hash(s)[0];
      this.seen.set(h, (this.seen.get(h) || 0) + 1);
      try {
        for (const m of moves) {
          const ns = apply(s, m);
          const v = -this.search(ns, depth - 1, -INF, full ? INF : -alpha, 1, true);
          out.push({ move: m, score: v });
          if (!full && v > alpha) alpha = v;
          else if (full && v > alpha) alpha = v;
        }
      } finally { this.seen.set(h, this.seen.get(h) - 1); }
      return out.sort((a, b) => b.score - a.score);
    }
    // root for a bot that overlooks things: iterative deepening over `moves`; exact scores for every move within `margin` of the best
    rootHuman(s, moves, maxD, margin) {
      let rs = moves.map((m) => ({ move: m, score: 0 })); const h = hash(s)[0];
      for (let d = 1; d <= maxD; d++) {
        const out = []; let best = -INF;
        this.seen.set(h, (this.seen.get(h) || 0) + 1);
        try {
          for (const r of rs) {
            this.last = r.move;
            const v = -this.search(apply(s, r.move), d - 1, -INF, best === -INF ? INF : margin - best, 1, true);
            out.push({ move: r.move, score: v }); if (v > best) best = v;
          }
        } catch (e) {
          if (!(e instanceof Timeout)) throw e;
          return d === 1 && out.length ? out.sort((a, b) => b.score - a.score) : rs; // the last finished depth
        } finally { this.seen.set(h, this.seen.get(h) - 1); }
        rs = out.sort((a, b) => b.score - a.score);
      }
      return rs;
    }
    // principal variation after `first`, followed through the transposition table (legality-checked)
    pvFrom(s, first, maxLen) {
      const pv = [first]; let cur = apply(s, first); const seen = new Set();
      while (pv.length < maxLen) {
        const [h1, h2] = hash(cur); if (seen.has(h1)) break; seen.add(h1);
        const e = this.tt.get(h1); if (!e || e.h2 !== h2 || !e.move || e.flag === 2) break;
        const m = legal(cur).find((x) => same(x, e.move)); if (!m) break;
        pv.push(m); cur = apply(cur, m);
      }
      return pv;
    }
  }
  const same = (a, b) => a.from === b.from && a.to === b.to && a.promo === b.promo;
  // signed moves-to-mate from the side to move's view (null if not a mate score)
  function mateOf(score) {
    if (score > MATE - 200) return (MATE - score + 1) >> 1;
    if (score < -MATE + 200) return -((MATE + score) >> 1);
    return null;
  }

  function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  // Best move + score by iterative deepening within `time` ms / `depth` plies. score: side-to-move view, centipawns, unclamped.
  // Returns {move, score, depth, mate, pv, alts}. mate: null | signed moves-to-mate (0 = side to move is already mated).
  // alts: top `multipv` (default 1) root moves [{move, score, mate, pv}], best first (alts[0] is the best line).
  function evaluateBest(s, o) {
    o = o || {};
    const moves = legal(s);
    if (!moves.length) {
      const mated = Chess.inCheck(s);
      return { move: null, score: mated ? -MATE : 0, depth: 0, mate: mated ? 0 : null, pv: [], alts: [] };
    }
    if (Chess.insufficient(s.board) || (s.half || 0) >= 100) return { move: null, score: 0, depth: 0, mate: null, pv: [], alts: [] };
    const nPV = Math.max(1, Math.min(o.multipv || 1, moves.length)), pvLen = o.pvLen || 6;
    const S = new Searcher({ deadline: Date.now() + (o.time || 1000), history: o.history, quiesce: o.quiesce, style: o.style, me: s.turn });
    const mk = (r) => ({ move: r.move, score: r.score, mate: mateOf(r.score), pv: S.pvFrom(s, r.move, pvLen) });
    let lines = [{ move: moves[0], score: 0, mate: null, pv: [moves[0]] }], depth = 0;
    const maxD = o.depth || 6;
    for (let d = 1; d <= maxD; d++) {
      try {
        const cur = []; const ex = [];
        for (let k = 0; k < nPV; k++) {
          const rs = S.rootScores(s, d, d === 1, ex);
          if (!rs.length) break;
          cur.push(rs[0]); ex.push(rs[0].move);
        }
        lines = cur.map(mk); depth = d;
        const b = lines[0];
        if (b.mate != null && b.mate > 0 && nPV === 1 && d >= 2 * b.mate - 1) break; // forced mate found and proven to its depth
        if (b.mate != null && b.mate < 0 && nPV === 1 && d >= -2 * b.mate) break;
      } catch (e) { if (e instanceof Timeout) break; throw e; }
    }
    return { move: lines[0].move, score: lines[0].score, depth, mate: lines[0].mate, pv: lines[0].pv, alts: lines };
  }

  // ---- opening book: profile.book = { w: ['e2e4 e7e5 f2f4', ...], b: [...] } (UCI lines from the start) ----
  // A line matches when the current position (by hash, so move orders and transpositions both count) appears in it with the
  // book side to move; the next move of the line is played. Several matching lines: a random one.
  const sqOf = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
  const nameOf = (i) => String.fromCharCode(97 + (i & 7)) + (8 - (i >> 3));
  const uci = (m) => nameOf(m.from) + nameOf(m.to) + (m.promo ? m.promo.toLowerCase() : '');
  function bookMove(s, book) {
    const lines = book && book[s.turn]; if (!lines || !lines.length) return null;
    const [t1, t2] = hash(s), hits = [];
    for (const line of lines) {
      const mv = String(line).trim().split(/\s+/); let cur = Chess.newGame();
      for (let k = 0; k < mv.length; k++) {
        const u = mv[k], m = legal(cur).find((x) => x.from === sqOf(u.slice(0, 2)) && x.to === sqOf(u.slice(2, 4)) && (x.promo || '') === (u[4] ? u[4].toUpperCase() : ''));
        if (!m) break;
        const [h1, h2] = hash(cur);
        if (h1 === t1 && h2 === t2 && cur.turn === s.turn) { hits.push(m); break; }
        cur = apply(cur, m);
      }
    }
    if (!hits.length) return null;
    const pick = hits[Math.floor(Math.random() * hits.length)];
    return legal(s).find((x) => same(x, pick)) || null;
  }
  // root-move bonuses for a styled bot: aggr (checks/captures) and trap (share of the opponent's replies that lose >= 150 cp
  // against a 1-ply + quiescence answer). Only the few moves within `margin` of the best are looked at, so it stays cheap.
  function styleRoot(S, s, rs, st) {
    if (!rs.length) return rs;
    const best = rs[0].score, margin = st.margin || 40;
    const out = rs.map((r) => ({ move: r.move, score: r.score }));
    for (const r of out) {
      if (r.score < best - margin || Math.abs(r.score) > MATE - 1000) continue;
      if (st.aggr) {
        const ns = apply(s, r.move);
        if (Chess.inCheck(ns)) r.score += st.aggr; else if (s.board[r.move.to] || r.move.flag === 'ep') r.score += st.aggr / 2;
      }
    }
    if (st.trap) {
      const w = best < -50 ? st.trap * 2 : st.trap; // more willing to set traps when behind
      const cand = out.filter((r) => r.score >= best - margin && Math.abs(r.score) < MATE - 1000).slice(0, 3);
      try {
        for (const r of cand) {
          const ns = apply(s, r.move), reps = legal(ns); if (!reps.length) continue;
          let lose = 0;
          for (const q of reps) { const v = S.search(apply(ns, q), 1, -INF, INF, 2, false); if (v >= r.score + 150) lose++; }
          r.score += Math.round(w * lose / reps.length);
        }
      } catch (e) { if (!(e instanceof Timeout)) throw e; }
    }
    return out;
  }

  // a bot with eyes: search what it sees, then pick among the moves it likes with a little noise in its judgement
  // does this move put a piece (not a pawn) on a square where a close enemy takes it for nothing? No gift: a capture, check or promotion
  function gift(s, m) {
    const p = s.board[m.from]; if (p[1] === 'P' || p[1] === 'K' || s.board[m.to]) return false;
    const ns = apply(s, m);
    const near = Chess.attackersOf(ns.board, m.to, ns.turn).some((a) => a.type === 'P' || a.type === 'N' || Math.max(Math.abs((a.sq >> 3) - (m.to >> 3)), Math.abs((a.sq & 7) - (m.to & 7))) <= 2);
    return near && Chess.see(ns.board, m.to, ns.turn) >= 200 && !Chess.inCheck(ns);
  }
  // material a capture wins on its square, after the best recaptures
  const wins = (s, m) => { const ns = apply(s, m); return VAL[s.board[m.to][1]] - Chess.see(ns.board, m.to, ns.turn); };
  const SEEN_LOSS = 170; // a move that the bot itself sees to be this much worse (cp) is never played, whatever the noise says
  function chooseHuman(s, moves, p, o) {
    const e = p.eyes, sight = new Sight(s, e), st = p.style, budget = Math.min(p.time || 1e9, o.time || 1e9);
    let big = 0; for (let i = 0; i < 64; i++) { const x = s.board[i]; if (x && x[1] !== 'K' && x[1] !== 'P') big += VAL[x[1]]; }
    const sigma = (p.sigma || 0) * (big <= 2600 ? e.end || 1 : 1), greed = e.greed || 0;
    const S = new Searcher({ deadline: budget < 1e9 ? Date.now() + budget : Infinity, history: o.history, style: st, me: s.turn, sight });
    const margin = Math.min(4.5 * sigma + greed * 500 + (p.plan ? 70 : 0), SEEN_LOSS) + (st ? (st.margin || 40) + (st.trap || 0) * 2 : 0) + 1;
    let dep = p.depth || 2; dep = Math.floor(dep) + (Math.random() < dep % 1 ? 1 : 0); // 2.3 = depth 2, and 3 in 30% of the moves
    let rs = S.rootHuman(s, sight.own(s, moves), dep, margin);
    if (st) rs = styleRoot(S, s, rs, st);
    // plan: the set-up the bot likes to play in the first moves, in this order ({ w: 'd2d4 c1f4 ...', b: '...' })
    const plan = p.plan && !(o.ply > 15) ? String(p.plan[s.turn] || '').split(' ') : [];
    // weak bots hope for too much in long lines; still, nobody puts a piece where the piece next to it takes it, with nothing in return
    // and a piece that is free now is taken now, also when the bot does not see that it can still run away
    if (e.see < 2) { for (const r of rs) if (gift(s, r.move)) r.score -= 300; else if (s.board[r.move.to]) r.score += Math.max(0, Math.min(250, wins(s, r.move) / 2)); rs.sort((x, y) => y.score - x.score); }
    // early on, a king or rook move that gives up castling needs a reason
    const keep = !(o.ply > 24) && (s.castle[s.turn + 'K'] || s.castle[s.turn + 'Q']) && !Chess.inCheck(s);
    const top = rs[0].score; let pick = rs[0].move, pv = -INF;
    for (const r of rs) {
      if (top - r.score > SEEN_LOSS) continue;
      const c = s.board[r.move.to] || r.move.flag === 'ep', at = plan.indexOf(uci(r.move));
      if (at >= 0) r.score += Math.max(20, 70 - at * 8);
      if (keep && !c && 'KR'.includes(s.board[r.move.from][1]) && !castles(r.move)) r.score -= 60;
      const v = r.score + gauss() * sigma + (c && greed ? greed * (s.board[r.move.to] ? VAL[s.board[r.move.to][1]] : 100) : 0);
      if (v > pv) { pv = v; pick = r.move; }
    }
    return pick;
  }

  // choose(state, profile, {history:[hash...], ply, time})
  // profile: depth, time, quiesce, sigma, blunder; optional eyes (what it overlooks, see Sight),
  // style (weights, see styleTerm) and book. Without them the
  // behaviour is exactly the classic one.
  function choose(s, profile, o) {
    o = o || {};
    const moves = legal(s); if (!moves.length) return null;
    if (moves.length === 1) return moves[0];
    const p = profile || {};
    if (p.book && !(o.ply > 30)) { const bm = bookMove(s, p.book); if (bm) return bm; }
    if (p.eyes) return chooseHuman(s, moves, p, o);
    if (p.blunder && Math.random() < p.blunder) {
      // a "random" blunder, but never throw away mate in one
      const nb = moves.filter((m) => { const ns = apply(s, m); return !(Chess.inCheck(ns) && !legal(ns).length); });
      return (nb.length ? nb : moves)[Math.floor(Math.random() * (nb.length ? nb.length : moves.length))] ;
    }
    const mateM = moves.find((m) => { const ns = apply(s, m); return Chess.inCheck(ns) && !legal(ns).length; });
    if (mateM && !(p.sigma > 100)) return mateM;
    const budget = Math.min(p.time || 1e9, o.time || 1e9);
    const sigma = (o.ply != null && o.ply < 8 && !p.sigma && (p.time || p.depth >= 4)) ? 18 : (p.sigma || 0); // variety in the opening
    if (sigma > 0 || !p.time) {
      // fixed depth, noisy selection among root moves
      const S = new Searcher({ deadline: Date.now() + (budget < 1e9 ? budget : 1e9), history: o.history, quiesce: p.quiesce, style: p.style, me: s.turn });
      let rs;
      try { rs = S.rootScores(s, Math.max(1, Math.min(p.depth || 2, (o.ply != null && o.ply < 8 && !p.sigma) ? 3 : 9)), sigma > 0); }
      catch (e) { if (e instanceof Timeout) return evaluateBest(s, { time: 200, depth: 3, history: o.history, style: p.style }).move; throw e; }
      if (p.style) rs = styleRoot(S, s, rs, p.style);
      let pick = rs[0], pv = -INF;
      for (const r of rs) { const v = r.score + gauss() * sigma; if (v > pv) { pv = v; pick = r; } }
      return pick.move;
    }
    return evaluateBest(s, { time: budget, depth: p.depth || 6, history: o.history, quiesce: p.quiesce, style: p.style }).move;
  }

  const api = { choose, evaluate: evaluateBest, evalStatic: evaluate, evalStyled, styleTerm, bookMove, hash, MATE };
  if (typeof module !== 'undefined') module.exports = api; else root.Bot = api;
})(this);
