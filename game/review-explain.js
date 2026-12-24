/* review-explain.js - why a reviewed move was bad and what the better move does, in plain words (English / Urdu). No DOM.
   UMD: global `ReviewExplain` or require('./review-explain.js').

   ReviewExplain.explain({ states, mv, res, k, lang:'en'|'ur', sanFull, Chess }) -> null | {
     kind     what was proved: 'mate' | 'stalemate' | 'hang' | 'fork' | 'pin' | 'skewer' | 'disc' | 'attack' | 'line' | 'missmate' | 'miss' | 'none'
     why      one sentence: what is wrong with the move        better  one sentence: what the better move does
     text     why + better
     from     'after' | 'before': where `line` starts: after the played move (the punishing line) or before it (the chance that was missed)
     line     moves to play on the board                       sans    their SAN
     lineText the same line with move numbers, "16.Bxh5 Bxh5 17.Qxh5" }
   states / mv / res / k are those of ReviewCore.build (k = index of the played move).

   Every claim is checked on the board. Material is only counted in positions where no capture is pending (settle()), a loss only counts when
   the engine's better line does not lose the same material, and a fork, pin or skewer is only named when the line then takes one of its targets.
   When nothing can be proved the text says so by giving the opponent's best reply and no reason (kind 'none'). */
(function (root) {
  'use strict';
  const VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 }, CNT = { P: 1, N: 3, B: 3, R: 5, Q: 9 };
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]], ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const FILES = 'abcdefgh', MAXPLY = 9;
  const opp = (c) => (c === 'w' ? 'b' : 'w');
  const sqName = (i) => FILES[i & 7] + (8 - (i >> 3));
  const same = (a, b) => !!a && !!b && a.from === b.from && a.to === b.to && (a.promo || null) === (b.promo || null);
  const getChess = () => (typeof Chess !== 'undefined' ? Chess : root.Chess || (typeof require === 'function' ? require('./engine.js') : null)); // eslint-disable-line no-undef
  const getSan = () => (root.PGN ? root.PGN.sanFull : typeof require === 'function' ? require('./pgn.js').sanFull : null);

  // ---------------------------------------------------------------- words (piece names and terms as in puzzle-explain.js)
  const NAME = { en: { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' }, ur: { K: 'کنگ', Q: 'کوئین', R: 'رُک', B: 'بشپ', N: 'نائٹ', P: 'پان' } };
  const SIDE = { en: { w: 'White', b: 'Black' }, ur: { w: 'سفید', b: 'کالے' } };
  const UR_L = { a: 'اے', b: 'بی', c: 'سی', d: 'ڈی', e: 'ای', f: 'ایف', g: 'جی', h: 'ایچ' }, UR_N = { 1: 'ون', 2: 'ٹو', 3: 'تھری', 4: 'فور', 5: 'فائیو', 6: 'سکس', 7: 'سیون', 8: 'ایٹ' };
  const EN_NUM = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'], UR_NUM = ['', 'ایک', 'دو', 'تین', 'چار', 'پانچ', 'چھ', 'سات', 'آٹھ'];
  // {m} played move, {r} best reply, {b} better move, {S} the side that moved, {O} the opponent, {T} a piece with its square, {P} a piece,
  // {L} material ("a rook for a knight"), {n} mate distance. <x|y> = masculine | feminine verb ending for the piece in question (Urdu).
  const TPL = {
    en: {
      mate1: 'After {m}, {r} is checkmate.', mateN: 'After {m}, {O} can force mate in {n}, starting with {r}.',
      stale: '{m} leaves {O} with no legal move, so the game is a draw by stalemate.',
      hangTo0: '{m} puts {P} on a square where nothing protects it, and {r} wins it.',
      hangToCheap: '{m} puts {P} where {A} can take it: {r} wins {L}.',
      hangToMore: '{m} puts {P} on a square with more attackers than defenders: {r} wins {L}.',
      badTake: '{m} takes {X}, but {r} takes back and {S} has lost {L}.',
      takeLose: '{m} takes {X}, but {r} takes {T}, and {S} ends up losing {L}.',
      hangOld: '{T} was already under attack and {m} does nothing about it: {r} wins {L}.',
      hangGuard: '{m} takes {D} away from protecting {T}, so {r} wins {L}.',
      hangNew: 'After {m}, {T} can be taken: {r} wins {L}.',
      fork: 'After {m}, {r} is a fork: it attacks {list} at once and wins {L}.',
      pinK: 'After {m}, {r} pins {T} to the king and wins {L}.', pin: 'After {m}, {r} pins {T} to {Y} and wins {L}.',
      skewer: 'After {m}, {r} is a skewer: it attacks {T} with {Y} behind it and wins {L}.',
      disc: 'After {m}, {r} opens a line so that {A} attacks {T}, and wins {L}.',
      attack: 'After {m}, {r} attacks {T}, and even the best defence loses {L}.',
      line: 'After {m}, the best line for {O} starts with {r} and wins {L}.',
      missMate: '{m} misses a forced mate.', missWin: '{m} misses a chance to win {L}.',
      none: 'After this, the best reply for {O} is {r}{w}: {line}.',
      noneEven: '{S} was clearly better before {m}, and now the game is about level. The best reply for {O} is {r}{w}: {line}.',
      noneLost: 'The game was about level before {m}, and now {O} is clearly better. The best reply is {r}{w}: {line}.', noneEnd: 'The engine found no single reason, only that another move was stronger.',
      bMate1: '{b} was checkmate.', bMateN: '{b} would have forced mate in {n}.',
      bFree: '{b} takes {T}, which nothing protects.', bTake: '{b} takes {T} and comes out ahead.', bFork: '{b} is a fork: it attacks {list} at once.',
      bPin: '{b} pins {T} and wins material.', bSkewer: '{b} is a skewer: it attacks {T} with {Y} behind it.', bAttack: '{b} attacks {T}, which cannot be saved.',
      bWin: '{b} wins {L} in the engine\'s line.', bWinLine: 'The move for that was {b}: {line}.', bDisc: '{b} opens a line so that {A} attacks {T}.',
      bStopMate: '{b} avoids the mate.', bMove: '{b} moves {P} out of danger.', bGuard: '{b} protects {T}.', bCapAtt: '{b} takes the attacker.', bKeep: '{b} keeps {T} safe.',
      bLess: '{b} avoids that loss.', bLesser: '{b} loses less.', bNone: 'The engine prefers {b}{w}.',
      // {w} above: what a move does by itself, a fact about the board and not a claim that it is the reason
      wTake: ', which takes {T}', wFork: ', which attacks {list} at once', wPinK: ', which pins {T} to the king', wPin: ', which pins {T} to {Y}', wSkewer: ', which attacks {T} with {Y} behind it',
      wDisc: ', which opens a line so that {A} attacks {T}', wAttack: ', which attacks {T}', wMove: ', which moves {P} out of danger'
    },
    ur: {
      mate1: '{m} کے بعد {r} سے چیک میٹ ہے۔', mateN: '{m} کے بعد {O} {r} سے شروع کر کے {n} چالوں میں چیک میٹ کر سکتا ہے۔',
      stale: '{m} کے بعد {O} کے پاس کوئی جائز چال نہیں رہتی، اس لیے کھیل اسٹیل میٹ سے برابر ہے۔',
      hangTo0: '{m} سے {P} ایسی جگہ جات<ا|ی> ہے جہاں اس کی کوئی حفاظت نہیں، اور {r} اسے جیت لیتی ہے۔',
      hangToCheap: '{m} سے {P} ایسی جگہ جات<ا|ی> ہے جہاں {A} اسے لے سکتا ہے: {r} سے {O} کو {L} ملتا ہے۔',
      hangToMore: '{m} سے {P} ایسی جگہ جات<ا|ی> ہے جہاں حملہ کرنے والے محافظوں سے زیادہ ہیں: {r} سے {O} کو {L} ملتا ہے۔',
      badTake: '{m} سے {X} تو ملتا ہے، مگر {r} واپس لے لیتی ہے اور {S} کا نقصان یہ ہے: {L}۔',
      takeLose: '{m} سے {X} تو ملتا ہے، مگر {r} {T} کو لے لیتی ہے اور آخر میں {S} کا نقصان یہ ہے: {L}۔',
      hangOld: '{T} پر پہلے سے حملہ تھا اور {m} اس کا کوئی علاج نہیں کرتی: {r} سے {O} کو {L} ملتا ہے۔',
      hangGuard: '{m} سے {T} کا محافظ ({D}) ہٹ جاتا ہے، اس لیے {r} سے {O} کو {L} ملتا ہے۔',
      hangNew: '{m} کے بعد {T} کو لیا جا سکتا ہے: {r} سے {O} کو {L} ملتا ہے۔',
      fork: '{m} کے بعد {r} فورک ہے: {list} پر ایک ساتھ حملہ ہوتا ہے اور {O} کو {L} ملتا ہے۔',
      pinK: '{m} کے بعد {r} سے {T} کنگ کے سامنے پن ہو جات<ا|ی> ہے اور {O} کو {L} ملتا ہے۔', pin: '{m} کے بعد {r} سے {T} پن ہو جات<ا|ی> ہے، پیچھے {Y} ہے، اور {O} کو {L} ملتا ہے۔',
      skewer: '{m} کے بعد {r} اسکیور ہے: {T} پر حملہ ہے اور پیچھے {Y} ہے، اور {O} کو {L} ملتا ہے۔',
      disc: '{m} کے بعد {r} سے راستہ کھلتا ہے، {A} {T} پر حملہ کرت<ا|ی> ہے اور {O} کو {L} ملتا ہے۔',
      attack: '{m} کے بعد {r} سے {T} پر حملہ ہوتا ہے، اور بہترین دفاع کے باوجود {O} کو {L} ملتا ہے۔',
      line: '{m} کے بعد {O} کی بہترین لائن {r} سے شروع ہوتی ہے اور اسے {L} ملتا ہے۔',
      missMate: '{m} سے یقینی چیک میٹ کا موقع نکل گیا۔', missWin: '{m} سے {L} جیتنے کا موقع نکل گیا۔',
      none: 'اس کے بعد {O} کا بہترین جواب {r} ہے{w}: {line}۔',
      noneEven: '{m} سے پہلے {S} کی پوزیشن واضح طور پر بہتر تھی، اب کھیل تقریباً برابر ہے۔ {O} کا بہترین جواب {r} ہے{w}: {line}۔',
      noneLost: '{m} سے پہلے کھیل تقریباً برابر تھا، اب {O} کی پوزیشن واضح طور پر بہتر ہے۔ بہترین جواب {r} ہے{w}: {line}۔', noneEnd: 'انجن کو کوئی ایک وجہ نہیں ملی، صرف یہ کہ دوسری چال زیادہ مضبوط تھی۔',
      bMate1: '{b} سے فوراً چیک میٹ تھا۔', bMateN: '{b} سے {n} چالوں میں چیک میٹ یقینی تھا۔',
      bFree: '{b} سے {T} مل جاتا ہے، جس کی کوئی حفاظت نہیں کر رہا۔', bTake: '{b} سے {T} مل جاتا ہے اور فائدہ رہتا ہے۔', bFork: '{b} فورک ہے: {list} پر ایک ساتھ حملہ ہوتا ہے۔',
      bPin: '{b} سے {T} پن ہو جات<ا|ی> ہے اور مہرہ ملتا ہے۔', bSkewer: '{b} اسکیور ہے: {T} پر حملہ ہے اور پیچھے {Y} ہے۔', bAttack: '{b} سے {T} پر حملہ ہوتا ہے اور اسے بچایا نہیں جا سکتا۔',
      bWin: 'انجن کی لائن میں {b} سے {L} ملتا ہے۔', bWinLine: 'اس کی چال {b} تھی: {line}۔', bDisc: '{b} سے راستہ کھلتا ہے اور {A} {T} پر حملہ کرت<ا|ی> ہے۔',
      bStopMate: '{b} سے چیک میٹ ٹل جاتا ہے۔', bMove: '{b} سے {P} خطرے سے نکل جات<ا|ی> ہے۔', bGuard: '{b} سے {T} کی حفاظت ہو جاتی ہے۔', bCapAtt: '{b} حملہ کرنے والے مہرے کو لے لیتی ہے۔', bKeep: '{b} سے {T} محفوظ رہت<ا|ی> ہے۔',
      bLess: '{b} سے یہ نقصان نہیں ہوتا۔', bLesser: '{b} سے نقصان کم ہوتا ہے۔', bNone: 'انجن کی پسند {b} ہے{w}۔',
      wTake: '، جو {T} کو لے لیتی ہے', wFork: '، جس سے {list} پر ایک ساتھ حملہ ہوتا ہے', wPinK: '، جس سے {T} کنگ کے سامنے پن ہو جات<ا|ی> ہے', wPin: '، جس سے {T} پن ہو جات<ا|ی> ہے اور پیچھے {Y} ہے', wSkewer: '، جس سے {T} پر حملہ ہوتا ہے اور پیچھے {Y} ہے',
      wDisc: '، جس سے راستہ کھلتا ہے اور {A} {T} پر حملہ کرت<ا|ی> ہے', wAttack: '، جس سے {T} پر حملہ ہوتا ہے', wMove: '، جس سے {P} خطرے سے نکل جات<ا|ی> ہے'
    }
  };
  const listJoin = (a, lang) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(lang === 'ur' ? '، ' : ', ') + (lang === 'ur' ? ' اور ' : ' and ') + a[a.length - 1]);
  const words = (lang) => ({
    sq: (i) => (lang === 'ur' ? UR_L[sqName(i)[0]] + ' ' + UR_N[sqName(i)[1]] : sqName(i)),
    pc: (t) => (lang === 'ur' ? NAME.ur[t] : 'the ' + NAME.en[t]),
    it: lang === 'ur' ? 'یہی مہرہ' : 'it',
    aPc: (t) => (lang === 'ur' ? NAME.ur[t] : 'a ' + NAME.en[t]),
    on(t, i) { return lang === 'ur' ? this.sq(i) + ' پر موجود ' + NAME.ur[t] : 'the ' + NAME.en[t] + ' on ' + sqName(i); },
    san: (s) => (lang === 'ur' ? '\u2066' + s + '\u2069' : s), // isolate the Latin move inside right-to-left text
    side: (c) => SIDE[lang][c],
    many(types) { // ['R','P','P'] -> "a rook and two pawns"
      const out = [];
      for (const t of 'QRBNP') { const n = types.filter((x) => x === t).length; if (n) out.push(lang === 'ur' ? UR_NUM[n] + ' ' + NAME.ur[t] : EN_NUM[n] + ' ' + NAME.en[t] + (n > 1 ? 's' : '')); }
      return listJoin(out, lang);
    },
    swap(won, given) { return given.length ? (lang === 'ur' ? this.many(given) + ' کے بدلے ' + this.many(won) : this.many(won) + ' for ' + this.many(given)) : this.many(won); }
  });
  function fill(lang, key, p) {
    let t = TPL[lang][key].replace(/<([^|>]*)\|([^>]*)>/g, (_, m, f) => (p.g === 'Q' ? f : m)).replace(/\{(\w+)\}/g, (_, k) => (p[k] == null ? '' : p[k]));
    t = t.replace(/\s+/g, ' ').trim();
    // a sentence starting with "the ..." gets a capital; one starting with a pawn move (e4, exd5) keeps its small letter
    return lang === 'en' ? t.replace(/^the /, 'The ') : t;
  }

  // ---------------------------------------------------------------- board facts
  const DIRS = { B: DIAG, R: ORTH, Q: DIAG.concat(ORTH) };
  function make(C, san) {
    const attacks = (b, from) => { const c = b[from] && b[from][0], out = []; for (let q = 0; q < 64; q++) if (b[q] && b[q][0] !== c && C.attackersOf(b, q, c).some((a) => a.sq === from)) out.push(q); return out; }; // enemy men attacked from `from`
    const bal = (b, me) => { let t = 0; for (const p of b) if (p) t += (p[0] === me ? 1 : -1) * VAL[p[1]]; return t; };
    const winsBySee = (b, q, by) => (b[q] ? C.see(b, q, by) : 0);
    // no capture, promotion or check pending: material can be counted here
    function calm(s) {
      if (C.inCheck(s)) return !C.legal(s).length;
      return !C.legal(s).some((m) => m.promo || (s.board[m.to] && winsBySee(s.board, m.to, s.turn) >= 100));
    }
    // play a line: steps [{m, st, nx, san, p (moving piece), cap (captured piece or null)}]
    function play(st, pv, max) {
      const out = []; let s = st;
      for (const x of (pv || []).slice(0, max || MAXPLY)) {
        const m = C.legal(s).find((y) => same(y, x)); if (!m) break;
        const nx = C.apply(s, m); let t = ''; try { t = san(m, s); } catch (e) { t = sqName(m.from) + sqName(m.to); }
        out.push({ m, st: s, nx, san: t, p: s.board[m.from], cap: m.flag === 'ep' ? opp(s.turn) + 'P' : s.board[m.to] || null }); s = nx;
      }
      return out;
    }
    // material swing of a line for `me`, measured against `base`: { net, at } at the first settled position with a swing of a pawn or more that the rest
    // of the line does not take back (so the text never claims more than the line keeps); without one, the last settled position. null: it never settles
    function settle(steps, base, me) {
      const b0 = bal(base.board, me), calms = [];
      steps.forEach((x, j) => { if (calm(x.nx)) calms.push({ at: j, net: bal(x.nx.board, me) - b0 }); });
      if (!calms.length) return null;
      const end = calms[calms.length - 1], first = calms.find((c) => Math.abs(c.net) >= 100 && end.net * Math.sign(c.net) >= Math.abs(c.net) - 60) || end;
      return { net: first.net, at: first.at };
    }
    // what changed hands up to ply `at`: men lost by / won by `me`, equal trades cancelled (a knight and a bishop count as equal)
    function swapOf(steps, at, me, seed) {
      const lost = (seed && seed.lost) || [], won = (seed && seed.won) || [], L = lost.slice(), W = won.slice();
      steps.slice(0, at + 1).forEach((x) => { if (x.cap) (x.p[0] === me ? W : L).push(x.cap[1]); });
      const cancel = (f) => { for (let i = 0; i < L.length; i++) { const j = W.findIndex((w) => f(L[i], w)); if (j >= 0) { L.splice(i, 1); W.splice(j, 1); i--; } } };
      cancel((a, b) => a === b); cancel((a, b) => CNT[a] === CNT[b]);
      return { lost: L, won: W, promo: steps.slice(0, at + 1).some((x) => x.m.promo) };
    }
    // pins and skewers by `me`'s line pieces: [{key, sl, x (front), y (behind), kind}]
    function lines(b, me) {
      const en = opp(me), out = [];
      for (let sq = 0; sq < 64; sq++) {
        const p = b[sq]; if (!p || p[0] !== me || !DIRS[p[1]]) continue;
        for (const [dr, dc] of DIRS[p[1]]) {
          const hit = []; let r = (sq >> 3) + dr, c = (sq & 7) + dc;
          while (r >= 0 && r < 8 && c >= 0 && c < 8 && hit.length < 2) { const q = r * 8 + c; if (b[q]) { if (b[q][0] !== en) break; hit.push(q); } r += dr; c += dc; }
          if (hit.length < 2) continue;
          const [x, y] = hit, tx = b[x][1], ty = b[y][1];
          const kind = tx === 'K' ? (VAL[ty] >= 300 ? 'skewer' : null) : ty === 'K' ? 'pinK' : VAL[ty] - VAL[tx] >= 200 ? 'pin' : VAL[tx] - VAL[ty] >= 200 && VAL[ty] >= 300 ? 'skewer' : null;
          if (kind) out.push({ key: sq + '-' + x + '-' + y, sl: sq, x, y, kind });
        }
      }
      return out;
    }
    // the tactic of the first move of a winning line (`by` = the side that plays it). Only named when the line goes on to take one of its targets by ply `at`
    // (loose = true: just what the move does on the board, whether or not it wins something).
    function tactic(steps, at, by, loose) {
      const a = steps[0]; if (!a) return null;
      const b = a.nx.board, b0 = a.st.board, en = opp(by), to = a.m.to, t = b[to][1];
      const track = (q) => { // was the man standing on q after the first move captured later in the line (followed if it moves)?
        let pos = q; for (let j = 1; j <= at && j < steps.length; j++) { const x = steps[j]; if (x.p[0] === by && x.m.to === pos && x.cap) return x; if (x.p[0] === en && x.m.from === pos) pos = x.m.to; }
        return null;
      };
      const hit = attacks(b, to), good = hit.filter((q) => b[q][1] !== 'K' && VAL[b[q][1]] >= 300 && (VAL[b[q][1]] > VAL[t] || !C.attackersOf(b, q, en).length));
      const king = hit.some((q) => b[q][1] === 'K'), takenBy = (q) => !!loose || !!track(q);
      if (!a.m.promo && winsBySee(b, to, en) < 100) {
        if ((good.length >= 2 || (king && good.length)) && good.some(takenBy)) return { kind: 'fork', targets: good, king };
        const was = new Set(lines(b0, by).map((r) => r.key));
        const rel = lines(b, by).filter((r) => !was.has(r.key) && r.sl === to && (takenBy(r.x) || (b[r.y][1] !== 'K' && takenBy(r.y))))[0];
        if (rel) return { kind: rel.kind === 'pinK' ? 'pin' : rel.kind, x: rel.x, y: rel.y, toKing: rel.kind === 'pinK' };
        for (let q = 0; q < 64; q++) { // a line piece behind the moving one now attacks something
          const p = b[q]; if (!p || p[0] !== by || !DIRS[p[1]] || q === to) continue;
          const old = attacks(b0, q), T = attacks(b, q).find((z) => old.indexOf(z) < 0 && b[z][1] !== 'K' && VAL[b[z][1]] >= 300 && takenBy(z));
          if (T != null) return { kind: 'disc', sl: q, x: T };
        }
      }
      const one = good.find(takenBy); if (one != null && attacks(b0, a.m.from).indexOf(one) < 0) return { kind: 'attack', x: one };
      return null;
    }
    return { attacks, bal, winsBySee, calm, play, settle, swapOf, lines, tactic };
  }

  // ---------------------------------------------------------------- the explanation
  function explain(o) {
    const C = o.Chess || getChess(), san = o.sanFull || getSan(), lang = o.lang === 'ur' ? 'ur' : 'en', k = o.k;
    const S = o.states[k], m = o.mv[k], A = o.states[k + 1], r = o.res && o.res[k], n = o.res && o.res[k + 1];
    if (!C || !san || !S || !m || !A || !r || !r.move || same(r.move, m)) return null;
    const F = make(C, san), W = words(lang), me = S.turn, en = opp(me), P = S.board[m.from], capM = m.flag === 'ep' ? en + 'P' : S.board[m.to] || null;
    const good = F.play(S, r.pv && r.pv.length ? r.pv : [r.move], MAXPLY), bad = n && n.move ? F.play(A, n.pv && n.pv.length ? n.pv : [n.move], MAXPLY) : [];
    if (!good.length) return null;
    const b1 = good[0], r1 = bad[0] || null, stat = C.status(A);
    const mateN = n && n.mate != null && n.mate > 0 ? n.mate : null, hadMate = r.mate != null && r.mate > 0 ? r.mate : null, wasMated = r.mate != null && r.mate < 0;
    const prm = { m: W.san(san(m, S)), r: r1 ? W.san(r1.san) : '', b: W.san(b1.san), S: W.side(me), O: W.side(en), g: P[1] };
    const say = (key, p) => fill(lang, key, Object.assign({}, prm, p));
    const listOf = (b, qs, king) => listJoin((king ? [W.pc('K')] : []).concat(qs.map((q) => W.on(b[q][1], q))), lang);
    const sb = r1 ? F.settle(bad, S, me) : null, sg = F.settle(good, S, me);
    let kind = 'none', why = '', better = '', from = 'after', at = 3, victim = null; // victim = {sq, t}: the man the opponent wins, for "keeps it safe"
    const keepsMate = mateN == null && stat !== 'checkmate';

    const lineOf = (src, len, k0) => src.slice(0, len).map((x, i) => { const j = k0 + i + (o.states[0].turn === 'b' ? 1 : 0); return (j % 2 === 0 ? (j >> 1) + 1 + '.' : i === 0 ? (j >> 1) + 1 + '...' : '') + x.san; }).join(' ');
    const survives = (steps, q) => { let pos = q; for (const x of steps) { if (x.p[0] === en && x.m.to === pos && x.cap) return false; if (x.p[0] === me && x.m.from === pos) pos = x.m.to; } return true; }; // is my man on q still there at the end of the line?

    const what = (x, by) => { // ", which attacks the queen on c5"
      const nb = x.nx.board, t = F.tactic([x], 0, by, true), on = (q) => W.on(nb[q][1], q);
      if (x.cap && x.m.flag !== 'ep') return say('wTake', { T: W.on(x.cap[1], x.m.to) });
      if (t && t.kind === 'fork') return say('wFork', { list: listOf(nb, t.targets, t.king) });
      if (t && t.kind === 'disc') return say('wDisc', { A: on(t.sl), T: on(t.x), g: nb[t.sl][1] });
      if (t) return say(t.toKing ? 'wPinK' : { pin: 'wPin', skewer: 'wSkewer', attack: 'wAttack' }[t.kind], { T: on(t.x), Y: t.y != null ? on(t.y) : '', g: nb[t.x][1] });
      if (x.p[1] !== 'K' && F.winsBySee(x.st.board, x.m.from, opp(by)) >= 200 && F.winsBySee(nb, x.m.to, opp(by)) < 100) return say('wMove', { P: W.pc(x.p[1]), g: x.p[1] });
      return '';
    };

    // ---- what is wrong with the played move
    const loses = sb && sb.net <= -100 && (!sg || sg.net - sb.net >= 100);
    if (stat === 'stalemate') { kind = 'stalemate'; why = say('stale'); }
    else if (mateN != null && r1 && !wasMated) { kind = 'mate'; why = say(mateN === 1 ? 'mate1' : 'mateN', { n: mateN }); at = 2 * mateN - 2; }
    else if (hadMate != null && keepsMate) { kind = 'missmate'; why = say('missMate'); from = 'before'; at = 2 * hadMate - 2; }
    else if (loses) {
      at = sb.at;
      const sw = F.swapOf(bad, at, me, { won: capM ? [capM[1]] : [], lost: [] }), ok = sw.lost.length && !sw.promo, q = r1.m.to, T = r1.cap, b = A.board;
      const wins = (t) => (sw.lost.length === 1 && sw.lost[0] === t && !sw.won.length ? W.it : W.swap(sw.lost, sw.won)); // "wins it" when it is exactly the man just named
      if (ok) {
        const named = T && F.winsBySee(b, q, en) >= 100 && sw.lost.some((t) => CNT[t] === CNT[T[1]]) && // the man taken first is one of those lost, and
          (!capM || q !== m.to || bad.slice(0, at + 1).every((x) => !x.cap || x.m.to === q)); // after a capture the whole loss happened on that square
        if (named) {
          kind = 'hang'; victim = { sq: q, t: T[1] };
          const guards = C.attackersOf(b, q, me), p = { T: W.on(T[1], q), P: W.pc(T[1]), D: W.pc(P[1]), g: T[1], L: capM && q === m.to ? W.swap(sw.lost, sw.won) : wins(T[1]), X: capM ? W.on(capM[1], m.to) : '', A: W.aPc(r1.p[1]) };
          if (q === m.to) why = capM ? say('badTake', p) : !guards.length && p.L === W.it ? say('hangTo0', p) : CNT[r1.p[1]] < CNT[T[1]] ? say('hangToCheap', p) : say(C.attackersOf(b, q, en).length > guards.length ? 'hangToMore' : 'hangNew', p);
          else if (capM) why = say('takeLose', Object.assign(p, { L: W.swap(sw.lost, sw.won) }));
          else if (S.board[q] === T && F.winsBySee(S.board, q, en) >= 100) why = say('hangOld', p);
          else if (S.board[q] === T && C.attackersOf(S.board, q, me).some((x) => x.sq === m.from) && !guards.some((x) => x.sq === m.to)) why = say('hangGuard', p);
          else why = say('hangNew', p);
        } else {
          const tc = F.tactic(bad, at, en), nb = r1.nx.board;
          if (tc) {
            kind = tc.kind;
            if (tc.kind === 'fork') why = say('fork', { list: listOf(nb, tc.targets, tc.king), L: W.swap(sw.lost, sw.won) });
            else { victim = { sq: tc.x, t: nb[tc.x][1] }; const p = { T: W.on(nb[tc.x][1], tc.x), Y: tc.y != null ? W.on(nb[tc.y][1], tc.y) : '', L: wins(nb[tc.x][1]), g: tc.kind === 'disc' ? nb[tc.sl][1] : nb[tc.x][1], A: tc.sl != null ? W.on(nb[tc.sl][1], tc.sl) : '' }; why = say(tc.toKing ? 'pinK' : tc.kind, p); }
          } else if (at < 4 || sb.net <= -200) { kind = 'line'; why = say('line', { L: W.swap(sw.lost, sw.won) }); } // a single pawn many moves later is too thin a reason
        }
      }
    }
    const gains = sg && sg.net >= 100 && (!sb || sg.net - sb.net >= 100);
    let gsw = null; if (gains && (sg.at < 4 || sg.net >= 200)) { gsw = F.swapOf(good, sg.at, me); if (!gsw.won.length || gsw.promo) gsw = null; }
    if (gsw && (kind === 'none' || (kind === 'line' && sg.net >= -sb.net))) { kind = 'miss'; why = say('missWin', { L: W.swap(gsw.won, gsw.lost) }); from = 'before'; at = sg.at; }
    if (kind === 'none') {
      const wp = (x) => (x.mate != null ? (x.mate > 0 ? 100 : 0) : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * (x.score || 0))) - 1)), w0 = wp(r), w1 = n ? 100 - wp(n) : 50; // same win % as ReviewCore
      why = !r1 ? say('noneEnd') : say(w0 >= 75 && w1 <= 60 && w1 >= 40 ? 'noneEven' : w0 >= 40 && w0 <= 60 && w1 <= 25 ? 'noneLost' : 'none', { line: W.san(lineOf(bad, 3, k + 1)), w: what(r1, en) });
    }

    // ---- what the better move does
    if (hadMate != null) better = say(hadMate === 1 ? 'bMate1' : 'bMateN', { n: hadMate });
    else if (kind === 'mate') better = say(wasMated ? 'bNone' : 'bStopMate', { w: '' });
    else if (gsw) {
      const q = b1.m.to, T = b1.cap, tc = F.tactic(good, sg.at, me), nb = b1.nx.board;
      if (T && !C.attackersOf(S.board, q, en).length) better = say('bFree', { T: W.on(T[1], q) });
      else if (T && F.winsBySee(S.board, q, me) >= 100) better = say('bTake', { T: W.on(T[1], q) });
      else if (tc && tc.kind === 'fork') better = say('bFork', { list: listOf(nb, tc.targets, tc.king) });
      else if (tc && tc.kind === 'disc') better = say('bDisc', { T: W.on(nb[tc.x][1], tc.x), A: W.on(nb[tc.sl][1], tc.sl), g: nb[tc.sl][1] });
      else if (tc) { const p = { T: W.on(nb[tc.x][1], tc.x), Y: tc.y != null ? W.on(nb[tc.y][1], tc.y) : '', g: nb[tc.x][1] }; better = say({ pin: 'bPin', skewer: 'bSkewer', attack: 'bAttack' }[tc.kind], p); }
      else better = kind === 'miss' ? say('bWinLine', { line: W.san(lineOf(good, 3, k)) }) : say('bWin', { L: W.swap(gsw.won, gsw.lost) });
    } else if (loses && kind !== 'none') {
      const nb = b1.nx.board; let q = victim && victim.sq; if (victim && q === m.to) q = m.from; // where that man stood before the move
      const T = q != null && S.board[q], p = T && T[0] === me ? { T: W.on(T[1], q), P: W.pc(T[1]), g: T[1] } : null;
      const danger = p && F.winsBySee(S.board, q, en) >= 100;
      if (danger && b1.m.from === q && F.winsBySee(nb, b1.m.to, en) < 100 && survives(good, q)) better = say('bMove', p);
      else if (danger && b1.cap && b1.m.to === r1.m.from) better = say('bCapAtt');
      else if (p && (danger || q === victim.sq) && b1.m.from !== q && F.winsBySee(nb, q, en) < 100 && survives(good, q)) better = say(danger && C.attackersOf(nb, q, me).some((x) => x.sq === b1.m.to) ? 'bGuard' : 'bKeep', p);
      else better = say(!sg ? 'bNone' : sg.net > -100 ? 'bLess' : 'bLesser');
    } else better = say('bNone', { w: what(b1, me) });

    const src = from === 'after' ? bad : good, len = Math.min(src.length, Math.max(1, kind === 'none' ? 4 : at + 1)), show = src.slice(0, len);
    const lineText = lineOf(src, len, from === 'after' ? k + 1 : k);
    return { kind, why, better, text: why + ' ' + better, from, line: show.map((x) => x.m), sans: show.map((x) => x.san), lineText, lang };
  }

  const api = { explain };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ReviewExplain = api;
})(typeof self !== 'undefined' ? self : this);
