/* review-explain.js - why a reviewed move was bad and what the better move does, in plain words (English / Urdu). No DOM.
   UMD: global `ReviewExplain` or require('./review-explain.js').

   ReviewExplain.explain({ states, mv, res, k, lang:'en'|'ur', sanFull, Chess }) -> null | {
     kind     what was proved. Material and mate: 'mate' 'stalemate' 'hang' 'fork' 'pin' 'skewer' 'disc' 'attack' 'trapped' 'line' 'missmate' 'miss' 'promo'.
              Smaller facts that the punishing line has and the better line has not: 'noCastle' 'castleGone' 'checks' 'chased' 'tempo' 'doubled' 'isolated'.
              Opening facts about the two moves: 'twice' 'side' 'edge' 'block' 'centre'. Nothing proved: 'none'
     cause    a stable code for statistics (CAUSES), null for 'none' and for a missed mate in more than five (too long to call a habit)
     why      one sentence: what is wrong with the move        better  one sentence: what the better move does
     text     why + better
     from     'after' | 'before': where `line` starts: after the played move (the punishing line) or before it (the chance that was missed)
     line     moves to play on the board                       sans    their SAN
     lineText the same line with move numbers, "16.Bxh5 Bxh5 17.Qxh5" }
   states / mv / res / k are those of ReviewCore.build (k = index of the played move).

   Every claim is checked on the board. Material is only counted in positions where no capture is pending (settle()), a loss only counts when
   the engine's better line does not lose the same material, and a fork, pin or skewer is only named when the line then takes one of its targets.
   A claimed gain must also fit how far the evaluation moved. When nothing can be proved the text gives the opponent's best reply and what the two
   moves do on the board, and names no reason (kind 'none'). Every text is two short sentences. */
(function (root) {
  'use strict';
  const VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 }, CNT = { P: 1, N: 3, B: 3, R: 5, Q: 9 };
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]], ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const FILES = 'abcdefgh', MAXPLY = 13;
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
      takeLose: 'After {m}, {r} takes {T}, and {S} loses {L}.',
      hangOld: '{T} was already under attack and {m} does nothing about it: {r} wins {L}.',
      hangGuard: '{m} takes {D} away from protecting {T}, so {r} wins {L}.',
      hangNew: 'After {m}, {T} can be taken: {r} wins {L}.',
      fork: 'After {m}, {r} is a fork: it attacks {list} at once and wins {L}.',
      pinK: 'After {m}, {r} pins {T} to the king and wins {L}.', pin: 'After {m}, {r} pins {T} to {Y} and wins {L}.',
      skewer: 'After {m}, {r} is a skewer: it attacks {T} with {Y} behind it and wins {L}.',
      disc: 'After {m}, {r} uncovers {A}, which attacks {T} and wins {L}.',
      attack: 'After {m}, {r} attacks {T}, and even the best defence loses {L}.',
      line: 'After {m}, the best line for {O} starts with {r} and wins {L}.',
      missMate: '{m} misses a forced mate.', slowMate: '{S} is still winning after {m}, but there was a forced mate.', missWin: '{m} misses a chance to win {L}.',
      mateOld: '{r} mate was already threatened, and {m} does not stop it.',
      forkB: 'After {m}, {r} attacks {list} at once.',
      centre: '{m} leaves the centre to {O}: {r} takes space there.',
      trapped: 'After {m}, {r} attacks {T}, which has no safe square to go to.',
      promo: 'After {m}, {O} gets a pawn to the last rank and makes a new queen.',
      noCastle: '{m} gives up the right to castle, so the king stays in the middle.',
      castleGone: 'After {m}, {r} checks the king, and moving it gives up the right to castle.',
      checks: 'After {m}, {r} starts a run of {c} checks in a row against the king.',
      chased: 'After {m}, {r} attacks {T}, so {S} has to spend a move saving it.', chasedAgain: '{m} puts {P} where {r} attacks it, so {S} has to spend another move on it.',
      tempo: '{m} misses a useful threat.', bTempo: '{b} attacks {T}, so {O} has to spend a move saving it.',
      doubled: 'After {m}, the best line for {O} leaves {S} with doubled pawns on the {f}-file.', isolated: 'After {m}, the best line for {O} leaves {S} with a pawn on {q} that no other pawn can protect.',
      twice: '{m} moves the same {p} again while {h} {S} knights and bishops are still at home.',
      side: '{m} brings out no piece and takes no space in the centre.',
      edge: '{m} puts the knight on the edge of the board, where it covers fewer squares.', block: '{m} gets in the way of {T}, which cannot come out for now.',
      none: 'After {m}, the best reply for {O} is {r}{w}.',
      noneEven: '{S} was clearly better before {m}, and now the game is about level.',
      noneLost: 'The game was about level before {m}, and now {O} is clearly better.', noneEnd: 'No single reason stands out here.',
      bMate1: '{b} was checkmate.', bMateN: '{b} would have forced mate in {n}.',
      bFree: '{b} takes {T}, which nothing protects.', bTake: '{b} takes {T} and comes out ahead.', bFork: '{b} is a fork: it attacks {list} at once.',
      bPin: '{b} pins {T} and wins material.', bSkewer: '{b} is a skewer: it attacks {T} with {Y} behind it.', bAttack: '{b} attacks {T}, which cannot be saved.',
      bWin: '{b} wins {L} in the engine\'s line.', bWinLine: 'The move for that was {b}: {line}.', bDisc: '{b} uncovers {A}, which attacks {T}.',
      bStopMate: '{b} avoids the mate.', bMove: '{b} moves {P} out of danger.', bGuard: '{b} protects {T}.', bCapAtt: '{b} takes the attacker.', bKeep: '{b} keeps {T} safe.',
      bLess: '{b} avoids that loss.', bLesser: '{b} loses less.', bNone: '{b} was stronger{w}.', bAlso: '{b} was only a little stronger{w}.',
      // {w} above: what a move does by itself, a fact about the board and not a claim that it is the reason (describe())
      wCastle: ': it brings the king to safety', wBack: ': it takes back on {q}', wTake: ': it takes {T}', wFork: ': it attacks {list} at once', wPinK: ': it pins {T} to the king', wPin: ': it pins {T} to {Y}',
      wDisc: ': it uncovers {A}, which attacks {T}', wAttack: ': it attacks {T}', wMove: ': it moves {P} out of danger', wGuard: ': it protects {T}', wStop: ': it does not allow {r}', wCheck: ': it checks the king',
      wDev: ': it brings out {P}', wCentre: ': it takes space in the centre', wOpen: ': it opens the way for {T}', wFile: ': it puts {P} on an open file', wPassed: ': it pushes a passed pawn',
      wKing: ': it brings the king towards the centre', wMore: ': {P} covers more squares there'
    },
    ur: {
      mate1: '{m} کے بعد {r} سے چیک میٹ ہے۔', mateN: '{m} کے بعد {O} {r} سے شروع کر کے {n} چالوں میں چیک میٹ کر سکتا ہے۔',
      stale: '{m} کے بعد {O} کے پاس کوئی جائز چال نہیں رہتی، اس لیے کھیل اسٹیل میٹ سے برابر ہے۔',
      hangTo0: '{m} سے {P} ایسی جگہ جات<ا|ی> ہے جہاں اس کی کوئی حفاظت نہیں، اور {r} اسے جیت لیتی ہے۔',
      hangToCheap: '{m} سے {P} ایسی جگہ جات<ا|ی> ہے جہاں {A} اسے لے سکتا ہے: {r} سے {O} کو {L} ملتا ہے۔',
      hangToMore: '{m} سے {P} ایسی جگہ جات<ا|ی> ہے جہاں حملہ کرنے والے محافظوں سے زیادہ ہیں: {r} سے {O} کو {L} ملتا ہے۔',
      badTake: '{m} سے {X} تو ملتا ہے، مگر {r} واپس لے لیتی ہے اور {S} کا نقصان یہ ہے: {L}۔',
      takeLose: '{m} کے بعد {r} {T} کو لے لیتی ہے، اور {S} کا نقصان یہ ہے: {L}۔',
      hangOld: '{T} پر پہلے سے حملہ تھا اور {m} اس کا کوئی علاج نہیں کرتی: {r} سے {O} کو {L} ملتا ہے۔',
      hangGuard: '{m} سے {T} کا محافظ ({D}) ہٹ جاتا ہے، اس لیے {r} سے {O} کو {L} ملتا ہے۔',
      hangNew: '{m} کے بعد {T} کو لیا جا سکتا ہے: {r} سے {O} کو {L} ملتا ہے۔',
      fork: '{m} کے بعد {r} فورک ہے: {list} پر ایک ساتھ حملہ ہوتا ہے اور {O} کو {L} ملتا ہے۔',
      pinK: '{m} کے بعد {r} سے {T} کنگ کے سامنے پن ہو جات<ا|ی> ہے اور {O} کو {L} ملتا ہے۔', pin: '{m} کے بعد {r} سے {T} پن ہو جات<ا|ی> ہے، پیچھے {Y} ہے، اور {O} کو {L} ملتا ہے۔',
      skewer: '{m} کے بعد {r} اسکیور ہے: {T} پر حملہ ہے اور پیچھے {Y} ہے، اور {O} کو {L} ملتا ہے۔',
      disc: '{m} کے بعد {r} سے راستہ کھلتا ہے، {A} {T} پر حملہ کرت<ا|ی> ہے اور {O} کو {L} ملتا ہے۔',
      attack: '{m} کے بعد {r} سے {T} پر حملہ ہوتا ہے، اور بہترین دفاع کے باوجود {O} کو {L} ملتا ہے۔',
      line: '{m} کے بعد {O} کی بہترین لائن {r} سے شروع ہوتی ہے اور اسے {L} ملتا ہے۔',
      missMate: '{m} سے یقینی چیک میٹ کا موقع نکل گیا۔', slowMate: '{m} کے بعد بھی {S} کی پوزیشن جیتنے والی ہے، مگر یقینی چیک میٹ کا موقع تھا۔', missWin: '{m} سے {L} جیتنے کا موقع نکل گیا۔',
      mateOld: '{r} سے چیک میٹ کا خطرہ پہلے سے تھا، اور {m} اسے نہیں روکتی۔',
      forkB: '{m} کے بعد {r} سے {list} پر ایک ساتھ حملہ ہوتا ہے۔',
      centre: '{m} سے درمیان {O} کے لیے خالی رہتا ہے، اور {r} وہاں جگہ لے لیتی ہے۔',
      trapped: '{m} کے بعد {r} سے {T} پر حملہ ہوتا ہے، اور اس کے پاس کوئی محفوظ خانہ نہیں۔',
      promo: '{m} کے بعد {O} کا پان آخری خانے تک پہنچ کر نئی کوئین بن جاتا ہے۔',
      noCastle: '{m} سے کیسلنگ کا حق ختم ہو جاتا ہے، اس لیے کنگ درمیان میں رہتا ہے۔',
      castleGone: '{m} کے بعد {r} سے چیک ہوتا ہے، اور کنگ ہٹانے سے کیسلنگ کا حق ختم ہو جاتا ہے۔',
      checks: '{m} کے بعد {r} سے کنگ پر لگاتار {c} چیک شروع ہو جاتے ہیں۔',
      chased: '{m} کے بعد {r} سے {T} پر حملہ ہوتا ہے، اور {S} کی ایک چال اسے بچانے میں لگتی ہے۔', chasedAgain: '{m} سے {P} ایسی جگہ جات<ا|ی> ہے جہاں {r} اس پر حملہ کرتی ہے، اس لیے {S} کی ایک اور چال اسی پر لگتی ہے۔',
      tempo: '{m} سے ایک مفید حملے کا موقع نکل گیا۔', bTempo: '{b} سے {T} پر حملہ ہوتا ہے، اور {O} کی ایک چال اسے بچانے میں لگتی ہے۔',
      doubled: '{m} کے بعد {S} کے دو پان ایک ہی فائل ({f}) پر آ جاتے ہیں۔', isolated: '{m} کے بعد {S} کا {q} والا پان اکیلا رہ جاتا ہے، کوئی دوسرا پان اس کی حفاظت نہیں کر سکتا۔',
      twice: '{m} سے وہی {p} دوبارہ چلتا ہے جبکہ {S} کے {h} نائٹ اور بشپ ابھی گھر میں ہیں۔',
      side: '{m} سے نہ کوئی مہرہ باہر آتا ہے نہ درمیان میں جگہ ملتی ہے۔',
      edge: '{m} سے نائٹ بورڈ کے کنارے پر جاتا ہے، جہاں وہ کم خانوں تک پہنچتا ہے۔', block: '{m} سے {T} کا راستہ بند ہو جاتا ہے اور وہ باہر نہیں آ سکتا۔',
      none: '{m} کے بعد {O} کا بہترین جواب {r} ہے{w}۔',
      noneEven: '{m} سے پہلے {S} کی پوزیشن واضح طور پر بہتر تھی، اب کھیل تقریباً برابر ہے۔',
      noneLost: '{m} سے پہلے کھیل تقریباً برابر تھا، اب {O} کی پوزیشن واضح طور پر بہتر ہے۔', noneEnd: 'یہاں کوئی ایک وجہ نمایاں نہیں۔',
      bMate1: '{b} سے فوراً چیک میٹ تھا۔', bMateN: '{b} سے {n} چالوں میں چیک میٹ یقینی تھا۔',
      bFree: '{b} سے {T} مل جاتا ہے، جس کی کوئی حفاظت نہیں کر رہا۔', bTake: '{b} سے {T} مل جاتا ہے اور فائدہ رہتا ہے۔', bFork: '{b} فورک ہے: {list} پر ایک ساتھ حملہ ہوتا ہے۔',
      bPin: '{b} سے {T} پن ہو جات<ا|ی> ہے اور مہرہ ملتا ہے۔', bSkewer: '{b} اسکیور ہے: {T} پر حملہ ہے اور پیچھے {Y} ہے۔', bAttack: '{b} سے {T} پر حملہ ہوتا ہے اور اسے بچایا نہیں جا سکتا۔',
      bWin: 'انجن کی لائن میں {b} سے {L} ملتا ہے۔', bWinLine: 'اس کی چال {b} تھی: {line}۔', bDisc: '{b} سے راستہ کھلتا ہے اور {A} {T} پر حملہ کرت<ا|ی> ہے۔',
      bStopMate: '{b} سے چیک میٹ ٹل جاتا ہے۔', bMove: '{b} سے {P} خطرے سے نکل جات<ا|ی> ہے۔', bGuard: '{b} سے {T} کی حفاظت ہو جاتی ہے۔', bCapAtt: '{b} حملہ کرنے والے مہرے کو لے لیتی ہے۔', bKeep: '{b} سے {T} محفوظ رہت<ا|ی> ہے۔',
      bLess: '{b} سے یہ نقصان نہیں ہوتا۔', bLesser: '{b} سے نقصان کم ہوتا ہے۔', bNone: '{b} زیادہ مضبوط چال تھی{w}۔', bAlso: '{b} تھوڑی سی بہتر چال تھی{w}۔',
      wCastle: '، اس سے کنگ محفوظ جگہ پہنچتا ہے', wBack: '، یہ {q} پر واپس لے لیتی ہے', wTake: '، یہ {T} کو لے لیتی ہے', wFork: '، اس سے {list} پر ایک ساتھ حملہ ہوتا ہے', wPinK: '، اس سے {T} کنگ کے سامنے پن ہو جات<ا|ی> ہے', wPin: '، اس سے {T} پن ہو جات<ا|ی> ہے اور پیچھے {Y} ہے',
      wDisc: '، اس سے راستہ کھلتا ہے اور {A} {T} پر حملہ کرت<ا|ی> ہے', wAttack: '، اس سے {T} پر حملہ ہوتا ہے', wMove: '، اس سے {P} خطرے سے نکل جات<ا|ی> ہے', wGuard: '، اس سے {T} کی حفاظت ہوتی ہے', wStop: '، اس سے {r} کا موقع نہیں ملتا', wCheck: '، اس سے کنگ کو چیک ہوتا ہے',
      wDev: '، اس سے {P} باہر آت<ا|ی> ہے', wCentre: '، اس سے درمیان میں جگہ ملتی ہے', wOpen: '، اس سے {T} کا راستہ کھلتا ہے', wFile: '، اس سے {P} کھلی فائل پر آت<ا|ی> ہے', wPassed: '، اس سے آزاد پان آگے بڑھتا ہے',
      wKing: '، اس سے کنگ درمیان کی طرف آتا ہے', wMore: '، وہاں {P} زیادہ خانوں تک پہنچت<ا|ی> ہے'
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

  // Short stable codes for the reason, stored with the analysis (analysis-store.js) and counted by weekly-core.js. Never rename one: saved games hold them.
  const CAUSE = { stalemate: 'gave-stalemate', mate: 'allowed-mate', missmate: 'missed-mate', hang: 'left-undefended', fork: 'allowed-fork', pin: 'allowed-pin', skewer: 'allowed-pin', disc: 'allowed-discovery',
    attack: 'trapped-piece', trapped: 'trapped-piece', line: 'lost-material', promo: 'allowed-promotion', noCastle: 'lost-castling', castleGone: 'lost-castling', checks: 'exposed-king', chased: 'lost-tempo',
    tempo: 'missed-threat', doubled: 'weak-pawns', isolated: 'weak-pawns', twice: 'slow-opening', side: 'slow-opening', edge: 'slow-opening', block: 'slow-opening', centre: 'slow-opening' };
  const CAUSES = [...new Set(Object.values(CAUSE))].concat('moved-into-danger', 'ignored-threat', 'bad-trade', 'missed-capture', 'missed-tactic');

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
      return { net: first.net, at: first.at, all: calms.filter((c) => Math.abs(c.net) >= 100 && end.net * Math.sign(c.net) >= Math.abs(c.net) - 60) };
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
        const rel = lines(b, by).filter((r) => !was.has(r.key) && r.sl === to && b[r.x][1] !== 'P' && (takenBy(r.x) || (b[r.y][1] !== 'K' && takenBy(r.y))))[0];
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
    // ---- facts used by the positional reasons and by describe()
    const HOME = { w: { N: [57, 62], B: [58, 61] }, b: { N: [1, 6], B: [2, 5] } };
    const atHome = (b, c) => ['N', 'B'].reduce((a, t) => a.concat(HOME[c][t].filter((q) => b[q] === c + t)), []);
    const canCastle = (s, c) => !!(s.castle && (s.castle[c + 'K'] || s.castle[c + 'Q']));
    const isCastle = (x) => x.p[1] === 'K' && Math.abs(x.m.to - x.m.from) === 2;
    const reach = (b, q) => { let n = 0; const c = b[q][0]; for (let z = 0; z < 64; z++) if (z !== q && !(b[z] && b[z][0] === c) && C.attackersOf(b, z, c).some((a) => a.sq === q)) n++; return n; }; // squares a piece can go to
    const pawns = (b, c) => { const f = [[], [], [], [], [], [], [], []]; for (let q = 0; q < 64; q++) if (b[q] === c + 'P') f[q & 7].push(q); return f; };
    const doubledFiles = (b, c) => pawns(b, c).map((l, i) => (l.length > 1 ? i : -1)).filter((i) => i >= 0);
    const isolated = (b, c) => { const f = pawns(b, c); return f.reduce((a, l, i) => a.concat(l.length && !(f[i - 1] || []).length && !(f[i + 1] || []).length ? l : []), []); };
    const passed = (b, q) => { const c = b[q][0], up = c === 'w' ? -1 : 1, e = opp(c) + 'P'; for (let rr = (q >> 3) + up; rr >= 0 && rr < 8; rr += up) for (let cc = (q & 7) - 1; cc <= (q & 7) + 1; cc++) if (cc >= 0 && cc < 8 && b[rr * 8 + cc] === e) return false; return true; };
    const flip = (s) => { const n = Object.assign({}, s, { turn: opp(s.turn), ep: null }); return C.inCheck(s) ? null : n; }; // the same position with the other side to move: what was already threatened
    return { attacks, bal, winsBySee, calm, play, settle, swapOf, lines, tactic, HOME, atHome, canCastle, isCastle, reach, doubledFiles, isolated, passed, flip };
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
    let cause = null, threat = null, kind = 'none', why = '', better = '', from = 'after', at = 3, victim = null; // victim = {sq, t}: the man the opponent wins, for "keeps it safe"
    const keepsMate = mateN == null && stat !== 'checkmate';

    const lineOf = (src, len, k0) => src.slice(0, len).map((x, i) => { const j = k0 + i + (o.states[0].turn === 'b' ? 1 : 0); return (j % 2 === 0 ? (j >> 1) + 1 + '.' : i === 0 ? (j >> 1) + 1 + '...' : '') + x.san; }).join(' ');
    const survives = (steps, q) => { let pos = q; for (const x of steps) { if (x.p[0] === en && x.m.to === pos && x.cap) return false; if (x.p[0] === me && x.m.from === pos) pos = x.m.to; } return true; }; // is my man on q still there at the end of the line?

    // what the move x does, as a clause that follows its name (": it attacks the queen on c5"); '' when there is nothing plain to say.
    // prev = the move before it; stop = the move that it should no longer allow
    const describe = (x, prev, stop) => {
      const by = x.p[0], en2 = opp(by), b0 = x.st.board, nb = x.nx.board, to = x.m.to, t = x.p[1], on = (q) => W.on(nb[q][1], q), safe = x.m.promo || F.winsBySee(nb, to, en2) < 100;
      if (F.isCastle(x)) return say('wCastle');
      if (x.cap && x.m.flag !== 'ep') return prev && prev.cap && prev.m.to === to ? say('wBack', { q: W.sq(to) }) : say('wTake', { T: W.on(x.cap[1], to) });
      const danger = (b, q, c) => F.winsBySee(b, q, c) >= 100;
      const hits = []; for (let q = 0; q < 64; q++) if (nb[q] && nb[q][0] === en2 && nb[q][1] !== 'K' && danger(nb, q, by) && !danger(b0, q, by)) hits.push(q);
      const mine = hits.filter((q) => F.attacks(nb, to).indexOf(q) >= 0), big = mine.filter((q) => nb[q][1] !== 'P'), chk = C.inCheck(x.nx);
      if (safe && (big.length > 1 || (chk && big.length && F.attacks(nb, to).some((q) => nb[q][1] === 'K')))) return say('wFork', { list: listOf(nb, big, chk) });
      if (t !== 'K' && danger(b0, x.m.from, en2) && t !== 'P' && safe && !(prev && F.winsBySee(b0, x.m.from, en2) < 200)) return say('wMove', { P: W.pc(t), g: t });
      for (let q = 0; q < 64; q++) if (q !== to && nb[q] && nb[q][0] === by && nb[q][1] !== 'K' && b0[q] === nb[q] && F.winsBySee(b0, q, en2) >= 100 && F.winsBySee(nb, q, en2) < 100) return say('wGuard', { T: on(q) });
      if (stop && !chk) { const y = C.legal(x.nx).find((z) => same(z, stop.m)), was = stop.cap ? F.winsBySee(stop.st.board, stop.m.to, en2) >= 100 : false; if ((!y && !(stop.cap && stop.m.to === m.to)) || (y && was && x.nx.board[stop.m.to] === stop.cap && F.winsBySee(nb, stop.m.to, en2) < 100)) return say('wStop', { r: W.san(stop.san) }); }
      if (safe && big.length) return say('wAttack', { T: on(big[0]) });
      const dc = safe && hits.find((q) => nb[q][1] !== 'P' && mine.indexOf(q) < 0), sl = dc != null && dc !== false ? C.attackersOf(nb, dc, by).map((a) => a.sq).find((q) => F.attacks(b0, q).indexOf(dc) < 0) : null;
      if (sl != null && sl !== to) return say('wDisc', { A: on(sl), T: on(dc), g: nb[sl][1] });
      if (safe && DIRS[t]) { const p = F.lines(nb, by).find((z) => z.sl === to && z.kind !== 'skewer' && nb[z.x][1] !== 'P' && nb[z.x][1] !== t && !(z.kind === 'pin' && !danger(nb, z.y, by) && VAL[nb[z.y][1]] < 500)); if (p) return say(p.kind === 'pinK' ? 'wPinK' : 'wPin', { T: on(p.x), Y: on(p.y), g: nb[p.x][1] }); }
      if (safe && F.HOME[by][t] && F.HOME[by][t].indexOf(x.m.from) >= 0 && k < 30) return say('wDev', { P: W.pc(t), g: t });
      if (chk) return say('wCheck');
      if (t === 'P') {
        if (F.passed(nb, to) && k > 30) return say('wPassed');
        if (k < 24 && safe && [27, 28, 35, 36].indexOf(to) >= 0) return say('wCentre');
        const o2 = F.atHome(nb, by).find((q) => nb[q][1] === 'B' && !F.reach(b0, q) && F.reach(nb, q) >= 2); if (o2 != null) return say('wOpen', { T: on(o2) });
      } else if (t === 'K') {
        const far = (q) => Math.max(Math.abs((q >> 3) - 3.5), Math.abs((q & 7) - 3.5)); if (!nb.some((p) => p && p[1] === 'Q') && far(to) < far(x.m.from)) return say('wKing');
      } else if (safe) {
        const open = (b, q) => { for (let i = q & 7; i < 64; i += 8) if (b[i] && b[i][1] === 'P') return false; return true; };
        if (t === 'R' && open(nb, to) && !(open(b0, x.m.from) && (x.m.from & 7) === (to & 7))) return say('wFile', { P: W.pc(t), g: t });
        if (F.reach(nb, to) >= F.reach(b0, x.m.from) + 3) return say('wMore', { P: W.pc(t), g: t });
      }
      return '';
    };

    const before = k && o.mv[k - 1] ? { m: o.mv[k - 1], cap: o.states[k - 1].board[o.mv[k - 1].to] } : null; // the opponent's move that was answered
    // ---- what is wrong with the played move
    // a claim must also fit what the engine thinks the move cost: not a queen when the evaluation moved by three pawns, not one pawn when it moved by six
    const drop = n && r.mate == null && n.mate == null && typeof r.score === 'number' && typeof n.score === 'number' ? r.score + n.score : 9999; // centipawns lost (9999: a mate, or not known)
    const fits = (net) => drop === 9999 || (net <= Math.min(drop + 250, 1.5 * drop + 100) && net >= 0.3 * Math.min(drop, 600));
    if (sb && sb.net <= -100) { const c = sb.all.find((x) => fits(-x.net - (sg && sg.net < 0 ? -sg.net : 0))); if (c) { sb.net = c.net; sb.at = c.at; } else sb.off = true; }
    const twin = capM && b1.cap && b1.m.to === m.to; // the better move takes the same man: no chance to take it was missed
    // the better line may lose the same thing much later: compare at about the same moment
    const early = sb && good.slice(0, sb.at + 4).filter((x) => F.calm(x.nx)).pop(), later = !!(early && sg && sg.net - sb.net < 100 && F.bal(early.nx.board, me) - F.bal(S.board, me) - sb.net >= 100);
    const loses = sb && !sb.off && sb.net <= -100 && (!sg || sg.net - sb.net >= 100 || later);
    if (stat === 'stalemate') { kind = 'stalemate'; why = say('stale'); }
    else if (mateN != null && r1 && !wasMated) { kind = 'mate'; at = 2 * mateN - 2;
      const f = mateN === 1 && F.flip(S), t = f && C.legal(f).find((x) => same(x, r1.m)), old = t && C.status(C.apply(f, t)) === 'checkmate';
      if (old) cause = 'ignored-threat'; why = say(old ? 'mateOld' : mateN === 1 ? 'mate1' : 'mateN', { n: mateN }); }
    else if (hadMate != null && keepsMate) { kind = 'missmate'; why = say(hadMate > 3 && n && (n.score || 0) <= -500 ? 'slowMate' : 'missMate'); from = 'before'; at = 2 * hadMate - 2; }
    else if (loses) {
      at = sb.at;
      const sw = F.swapOf(bad, at, me, { won: capM ? [capM[1]] : [], lost: [] }), ok = sw.lost.length && !sw.promo, q = r1.m.to, T = r1.cap, b = A.board;
      const wins = (t) => (sw.lost.length === 1 && sw.lost[0] === t && !sw.won.length ? W.it : W.swap(sw.lost, sw.won)); // "wins it" when it is exactly the man just named
      if (ok) {
        const named = T && F.winsBySee(b, q, en) >= 100 && sw.lost.every((t) => CNT[t] <= CNT[T[1]]) && sw.lost.some((t) => CNT[t] === CNT[T[1]]) && // the man taken first is the biggest one lost, and
          (!capM || q !== m.to || bad.slice(0, at + 1).every((x) => !x.cap || x.m.to === q)); // after a capture the whole loss happened on that square
        if (named) {
          kind = 'hang'; victim = { sq: q, t: T[1] };
          const guards = C.attackersOf(b, q, me), p = { T: W.on(T[1], q), P: W.pc(T[1]), D: W.pc(P[1]), g: T[1], L: capM && q === m.to ? W.swap(sw.lost, sw.won) : wins(T[1]), X: capM ? W.on(capM[1], m.to) : '', A: W.aPc(r1.p[1]) };
          if (q === m.to) { cause = capM ? 'bad-trade' : 'moved-into-danger'; why = capM ? say('badTake', p) : !guards.length && p.L === W.it ? say('hangTo0', p) : CNT[r1.p[1]] < CNT[T[1]] ? say('hangToCheap', p) : say(C.attackersOf(b, q, en).length > guards.length ? 'hangToMore' : 'hangNew', p); }
          else if (capM && p.L !== W.it) { cause = 'bad-trade'; why = say('takeLose', p); }
          else if (S.board[q] === T && F.winsBySee(S.board, q, en) >= 100) { cause = 'ignored-threat'; why = say('hangOld', p); }
          else if (S.board[q] === T && C.attackersOf(S.board, q, me).some((x) => x.sq === m.from) && !guards.some((x) => x.sq === m.to)) why = say('hangGuard', p);
          else why = say('hangNew', p);
        } else {
          const tc = F.tactic(bad, at, en), nb = r1.nx.board;
          if (tc) {
            kind = tc.kind;
            if (tc.kind === 'fork') why = say('fork', { list: listOf(nb, tc.targets, tc.king), L: W.swap(sw.lost, sw.won) });
            else { victim = { sq: tc.x, t: nb[tc.x][1] }; const p = { T: W.on(nb[tc.x][1], tc.x), Y: tc.y != null ? W.on(nb[tc.y][1], tc.y) : '', L: wins(nb[tc.x][1]), g: tc.kind === 'disc' ? nb[tc.sl][1] : nb[tc.x][1], A: tc.sl != null ? W.on(nb[tc.sl][1], tc.sl) : '' }; why = say(tc.toKing ? 'pinK' : tc.kind, p); }
          } else if ((at < 4 && drop >= 100) || sb.net <= -200) { kind = 'line'; why = say('line', { L: W.swap(sw.lost, sw.won) }); } // a single pawn many moves later is too thin a reason
        }
      }
    }
    const gc = sg && sg.net >= 100 && !twin && (!sb || sg.net - sb.net >= 100) ? sg.all.find((x) => fits(x.net - (sb && !sb.off ? Math.max(0, sb.net) : 0))) : null, gains = !!gc; if (gc) { sg.net = gc.net; sg.at = gc.at; }
    let gsw = null; if (gains && (sg.at < 4 || sg.net >= 200)) { gsw = F.swapOf(good, sg.at, me); if (!gsw.won.length || gsw.promo) gsw = null; }
    if (gsw && drop < 100 && sg.net < 200 && !(b1.cap && F.winsBySee(S.board, b1.m.to, me) >= 100)) gsw = null; // a pawn some moves later in a line that is hardly better proves little
    if (gsw && (kind === 'none' || (kind === 'line' && sg.net >= -sb.net))) { kind = 'miss'; why = say('missWin', { L: W.swap(gsw.won, gsw.lost) }); from = 'before'; at = sg.at; }
    // ---- no material reason: a fact that the punishing line shows and the better line does not have (positional()), else the best reply
    const wp = (x) => (x.mate != null ? (x.mate > 0 ? 100 : 0) : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * (x.score || 0))) - 1)), w0 = wp(r), w1 = n ? 100 - wp(n) : w0; // same win % as ReviewCore
    const positional = () => {
      const b = A.board, nb = r1.nx.board, q0 = r1.m.to, x2 = bad[1], inLine = (steps, f) => steps.slice(0, 5).some(f), mineK = (x) => x.p === me + 'K';
      const queens = b.some((p) => p === en + 'Q'), castled = (steps) => steps.some((x) => mineK(x) && F.isCastle(x));
      // the opponent's pawn makes a queen in this line only
      const pr = bad.findIndex((x) => x.p[0] === en && x.m.promo === 'Q' && C.see(x.nx.board, x.m.to, me) < 100);
      if (pr >= 0 && !good.some((x) => x.p[0] === en && x.m.promo)) { at = pr; return ['promo', say('promo')]; }
      // checks in a row
      let run = 0; while (bad[2 * run] && C.inCheck(bad[2 * run].nx)) run++;
      let run2 = 0; while (good[1 + 2 * run2] && C.inCheck(good[1 + 2 * run2].nx)) run2++;
      if (run >= 3 && run2 < 2 && queens) { at = 2 * run - 2; return ['checks', say('checks', { c: lang === 'ur' ? UR_NUM[Math.min(run, 8)] : EN_NUM[Math.min(run, 8)] })]; }
      // castling
      if (queens && drop < 450 && F.canCastle(S, me) && k < 40) {
        const keeps = !F.isCastle({ p: P, m }) && (castled(good) || (F.canCastle(good[good.length - 1].nx, me) && good.length > 4));
        if (keeps && !F.canCastle(A, me) && P[1] === 'K' && !castled([{ p: P, m }])) { at = 0; return ['noCastle', say('noCastle')]; }
        if (keeps && drop < 320 && F.canCastle(A, me) && C.inCheck(r1.nx) && x2 && mineK(x2) && C.legal(r1.nx).filter((z) => r1.nx.board[z.from] !== me + 'K').every((z) => F.winsBySee(C.apply(r1.nx, z).board, z.to, en) >= 100)) { at = 1; return ['castleGone', say('castleGone')]; }
      }
      // a double attack that the line does not resolve
      if (drop >= 150 && drop !== 9999 && !C.inCheck(A) && !(good[1] && same(good[1].m, r1.m)) && F.winsBySee(nb, q0, me) < 100) {
        const T = F.attacks(nb, q0), big = T.filter((q) => VAL[nb[q][1]] >= 300 && F.winsBySee(nb, q, en) >= 200 && F.winsBySee(b, q, en) < 100), kg = T.some((q) => nb[q][1] === 'K');
        if (big.length > 1 || (kg && big.length)) { at = Math.min(2, bad.length - 1); return ['fork', say('forkB', { list: listOf(nb, big, kg) })]; }
      }
      // a piece attacked by the reply: nowhere to go, or it has to move (again)
      const hit = []; for (let q = 0; q < 64; q++) if (nb[q] && nb[q][0] === me && VAL[nb[q][1]] >= 300 && nb[q] === b[q] && F.winsBySee(nb, q, en) >= 150 && F.winsBySee(b, q, en) < 100) hit.push(q);
      if (hit.length === 1 && F.winsBySee(nb, q0, me) < 100 && !C.inCheck(r1.nx)) {
        const q = hit[0], ms = C.legal(r1.nx), safeMove = ms.some((z) => z.from === q && F.winsBySee(C.apply(r1.nx, z).board, z.to, en) < 100);
        const saved = ms.some((z) => { const y = C.apply(r1.nx, z).board; return z.from !== q && y[q] === nb[q] && F.winsBySee(y, q, en) < 100; }), p = { T: W.on(nb[q][1], q), P: W.pc(nb[q][1]), g: nb[q][1] };
        const same1 = good[1] && same(good[1].m, r1.m); // the better move allows the same attack: not the reason
        if (!same1 && !safeMove && !saved && F.attacks(nb, q0).indexOf(q) >= 0 && drop >= 150) { at = 0; return ['trapped', say('trapped', p)]; }
        if (!same1 && safeMove && x2 && x2.m.from === q && !x2.cap && drop < 200 && F.attacks(nb, q0).indexOf(q) >= 0) { at = 1; return ['chased', say(q === m.to ? 'chasedAgain' : 'chased', p)]; }
      }
      // the better move makes a threat that costs the opponent a move
      if (drop >= 50 && drop < 250 && !b1.cap && !C.inCheck(S) && !C.inCheck(b1.nx) && good[1] && !good[1].cap && F.winsBySee(b1.nx.board, b1.m.to, en) < 100) {
        const gb = b1.nx.board, th = F.attacks(gb, b1.m.to).filter((q) => VAL[gb[q][1]] >= 300 && F.winsBySee(gb, q, me) >= 150 && F.winsBySee(S.board, q, me) < 100);
        const same2 = bad.slice(0, 5).some((x) => x.p[0] === me && same(x.m, b1.m)), g2 = good[1];
        if (th.length === 1 && !same2 && F.attacks(gb, th[0]).indexOf(b1.m.to) < 0 && (g2.m.from === th[0] || F.winsBySee(g2.nx.board, th[0], me) < 100)) { from = 'before'; at = 1; threat = th[0]; return ['tempo', say('tempo')]; }
      }
      if (drop > 160) return null; // the facts below are too small to explain more than that
      // pawns: new weak pawns that are still there at the end of this line
      const e1 = bad.slice(0, 5).reverse().find((x) => F.calm(x.nx)), e2 = good.slice(0, 5).reverse().find((x) => F.calm(x.nx));
      if (e1 && e2) {
        const nw = (f) => { const old = f(S.board, me).concat(f(e2.nx.board, me)).map((q) => q & 7); return f(e1.nx.board, me).find((q) => old.indexOf(q & 7) < 0); }, // on a file where there was none
          i1 = bad.indexOf(e1), last = bad.slice().reverse().find((x) => F.calm(x.nx)), stays = (f, q) => f(last.nx.board, me).some((z) => (z & 7) === (q & 7)); // and not taken a few moves later
        const d = nw(F.doubledFiles), iso = nw(F.isolated), more = (f) => f(e1.nx.board, me).length > f(S.board, me).length && f(e1.nx.board, me).length > f(e2.nx.board, me).length;
        if (d != null && more(F.doubledFiles) && stays(F.doubledFiles, d)) { at = i1; return ['doubled', say('doubled', { f: lang === 'ur' ? UR_L[FILES[d]] : FILES[d] })]; }
        if (drop <= 110 && iso != null && more(F.isolated) && stays(F.isolated, iso) && b[iso] !== undefined) { at = i1; return ['isolated', say('isolated', { q: W.sq(iso) })]; }
      }
      // the opening: what the move does not do, when the better one does it
      const home = F.atHome(S.board, me), minor = (t) => t === 'N' || t === 'B', t = P[1], bt = b1.p[1];
      const dev = (minor(bt) && home.indexOf(b1.m.from) >= 0) || F.isCastle(b1) || (bt === 'P' && [27, 28, 35, 36].indexOf(b1.m.to) >= 0);
      if (k < 20 && home.length >= 2 && dev && !capM && !C.inCheck(S) && !C.inCheck(A) && F.winsBySee(S.board, m.from, en) < 100) {
        at = 0;
        const shut = home.find((q) => q !== m.from && S.board[q][1] === 'B' && F.reach(S.board, q) >= 2 && !F.reach(b, q)); if (shut != null) return ['block', say('block', { T: W.on('B', shut) })];
        if (t === 'N' && home.indexOf(m.from) >= 0 && ((m.to & 7) === 0 || (m.to & 7) === 7)) return ['edge', say('edge')];
        if (minor(t) && home.indexOf(m.from) < 0) return ['twice', say('twice', { p: NAME[lang][t], h: lang === 'ur' ? UR_NUM[home.length] : EN_NUM[home.length] })];
        if (t === 'P' && [0, 1, 6, 7].indexOf(m.from & 7) >= 0 && !F.attacks(b, m.to).length && !home.some((q) => S.board[q][1] === 'B' && F.reach(b, q) > F.reach(S.board, q))) return ['side', say('side')];
      }
      const mid = [27, 28, 35, 36]; // d5 e5 d4 e4
      if (k < 20 && !capM && !C.inCheck(S) && !C.inCheck(A) && bt === 'P' && mid.indexOf(b1.m.to) >= 0 && !b1.cap && r1.p[1] === 'P' && !r1.cap && mid.indexOf(q0) >= 0 && !(t === 'P' && mid.indexOf(m.to) >= 0)) { at = 0; return ['centre', say('centre')]; }
      return null;
    };
    const matter = kind !== 'none';
    if (kind === 'none') {
      const f = r1 ? positional() : null;
      if (f) { kind = f[0]; why = f[1]; }
      else { at = 3; why = !r1 ? say('noneEnd') : say(w0 >= 75 && w1 <= 60 && w1 >= 40 ? 'noneEven' : w0 >= 40 && w0 <= 60 && w1 <= 25 ? 'noneLost' : 'none', { w: describe(r1, { m, cap: capM }, null) }); }
    }

    // ---- what the better move does
    if (threat != null) better = say('bTempo', { T: W.on(b1.nx.board[threat][1], threat) });
    else if (hadMate != null) better = say(hadMate === 1 ? 'bMate1' : 'bMateN', { n: hadMate });
    else if (kind === 'mate') better = say(wasMated ? 'bNone' : 'bStopMate', { w: '' });
    else if (gsw) {
      const q = b1.m.to, T = b1.cap, tc = F.tactic(good, sg.at, me), nb = b1.nx.board;
      if (T && !C.attackersOf(S.board, q, en).length) better = say('bFree', { T: W.on(T[1], q) });
      else if (T && F.winsBySee(S.board, q, me) >= 100) better = say('bTake', { T: W.on(T[1], q) });
      else if (tc && tc.kind === 'fork') better = say('bFork', { list: listOf(nb, tc.targets, tc.king) });
      else if (tc && tc.kind === 'disc') better = say('bDisc', { T: W.on(nb[tc.x][1], tc.x), A: W.on(nb[tc.sl][1], tc.sl), g: nb[tc.sl][1] });
      else if (tc) { const p = { T: W.on(nb[tc.x][1], tc.x), Y: tc.y != null ? W.on(nb[tc.y][1], tc.y) : '', g: nb[tc.x][1] }; better = say({ pin: 'bPin', skewer: 'bSkewer', attack: 'bAttack' }[tc.kind], p); }
      else better = kind === 'miss' ? say('bWinLine', { line: W.san(lineOf(good, 3, k)) }) : say('bWin', { L: W.swap(gsw.won, gsw.lost) });
    } else if (loses && matter) {
      const nb = b1.nx.board; let q = victim && victim.sq; if (victim && q === m.to) q = m.from; // where that man stood before the move
      const T = q != null && S.board[q], p = T && T[0] === me ? { T: W.on(T[1], q), P: W.pc(T[1]), g: T[1] } : null;
      const danger = p && F.winsBySee(S.board, q, en) >= 100;
      if (b1.cap && !(danger && b1.m.to === r1.m.from)) better = say('bNone', { w: describe(b1, before, r1) });
      else if (danger && b1.m.from === q && F.winsBySee(nb, b1.m.to, en) < 100 && survives(good, q)) better = say('bMove', p);
      else if (danger && b1.cap && b1.m.to === r1.m.from) better = say('bCapAtt');
      else if (p && (danger || q === victim.sq) && b1.m.from !== q && F.winsBySee(nb, q, en) < 100 && survives(good, q)) better = say(danger && C.attackersOf(nb, q, me).some((x) => x.sq === b1.m.to) ? 'bGuard' : 'bKeep', p);
      else better = later || !sg ? say('bNone', { w: describe(b1, before, r1) }) : say(sg.net > -100 ? 'bLess' : 'bLesser');
    } else better = say(drop < 80 ? 'bAlso' : 'bNone', { w: describe(b1, before, r1) });

    const src = from === 'after' ? bad : good, len = Math.min(src.length, Math.max(1, kind === 'none' ? 4 : at + 1)), show = src.slice(0, len);
    const lineText = lineOf(src, len, from === 'after' ? k + 1 : k);
    return { kind, cause: kind === 'missmate' && hadMate > 5 ? null : cause || (kind === 'miss' ? (b1.cap && F.winsBySee(S.board, b1.m.to, me) >= 100 ? 'missed-capture' : 'missed-tactic') : CAUSE[kind]) || null, why, better, text: why + ' ' + better, from, line: show.map((x) => x.m), sans: show.map((x) => x.san), lineText, lang };
  }

  const api = { explain, CAUSES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ReviewExplain = api;
})(typeof self !== 'undefined' ? self : this);
