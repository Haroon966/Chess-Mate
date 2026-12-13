/* PuzzleExplain: explains a solved puzzle in words (English / Urdu), derived from the real position via the Chess engine.
 *   PuzzleExplain.explain(puzzle, {lang:'en'|'ur'}) ->
 *     { headline, steps:[{moveIdx, san, text, arrows:[[from,to]], highlight:[sq]}], summary, patterns:[string], speech }
 * puzzle = {fen (solver to move), moves:[uci...] (solver at even idx), themes?:[...], goal:'mate'|'win', theme?}
 * Squares are 0..63 with a8=0 (r*8+c). No symbols in `speech` (squares spelled "e 4"; Urdu = Urdu script only).
 * UMD: window.PuzzleExplain / module.exports. Needs the global Chess (engine.js) in the browser. */
(function (root) {
  'use strict';
  var Chess = null;
  function eng() {
    if (Chess) return Chess;
    Chess = root.Chess || (typeof require === 'function' ? require('./engine.js') : null);
    if (!Chess) throw new Error('PuzzleExplain needs engine.js (global Chess)');
    return Chess;
  }

  // ---------------------------------------------------------------- basics
  var FILES = 'abcdefgh';
  var VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
  var KN = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  var DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  var ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  var opp = function (c) { return c === 'w' ? 'b' : 'w'; };
  var inB = function (r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; };
  var sqName = function (i) { return FILES[i & 7] + (8 - (i >> 3)); };
  var S = function (i) { return '§' + sqName(i) + '§'; }; // marker, converted per output mode
  function hash(str) { var h = 5381; for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return h >>> 0; }

  function rayFrom(b, sq, dr, dc) {
    var out = [], r = (sq >> 3) + dr, c = (sq & 7) + dc;
    while (inB(r, c)) { out.push(r * 8 + c); if (b[r * 8 + c]) break; r += dr; c += dc; }
    return out;
  }
  function dirsOf(t) { return t === 'B' ? DIAG : t === 'R' ? ORTH : t === 'Q' ? DIAG.concat(ORTH) : []; }
  function pieceAttacks(b, sq) {
    var p = b[sq]; if (!p) return [];
    var t = p[1], r = sq >> 3, c = sq & 7, out = [], i;
    if (t === 'P') { var rr = p[0] === 'w' ? r - 1 : r + 1; [-1, 1].forEach(function (dc) { if (inB(rr, c + dc)) out.push(rr * 8 + c + dc); }); return out; }
    if (t === 'N') { KN.forEach(function (d) { if (inB(r + d[0], c + d[1])) out.push((r + d[0]) * 8 + c + d[1]); }); return out; }
    if (t === 'K') { for (var a = -1; a <= 1; a++) for (var d2 = -1; d2 <= 1; d2++) if ((a || d2) && inB(r + a, c + d2)) out.push((r + a) * 8 + c + d2); return out; }
    var ds = dirsOf(t);
    for (i = 0; i < ds.length; i++) out = out.concat(rayFrom(b, sq, ds[i][0], ds[i][1]));
    return out;
  }
  var mat = function (b, col) { var n = 0; for (var i = 0; i < 64; i++) if (b[i] && b[i][0] === col) n += VAL[b[i][1]]; return n; };

  function uciOf(m) { return sqName(m.from) + sqName(m.to) + (m.promo ? m.promo.toLowerCase() : ''); }

  function sanOf(s, m, legalList, s2) {
    var C = eng(), p = s.board[m.from], base;
    if (m.flag === 'castleK') base = 'O-O';
    else if (m.flag === 'castleQ') base = 'O-O-O';
    else {
      var t = p[1], cap = !!s.board[m.to] || m.flag === 'ep';
      if (t === 'P') { base = (cap ? FILES[m.from & 7] + 'x' : '') + sqName(m.to); if (m.promo) base += '=' + m.promo.toUpperCase(); }
      else {
        base = t;
        var amb = legalList.filter(function (o) { return o !== m && s.board[o.from] === p && o.to === m.to; });
        if (amb.length) {
          if (!amb.some(function (o) { return (o.from & 7) === (m.from & 7); })) base += FILES[m.from & 7];
          else if (!amb.some(function (o) { return (o.from >> 3) === (m.from >> 3); })) base += (8 - (m.from >> 3));
          else base += sqName(m.from);
        }
        if (cap) base += 'x';
        base += sqName(m.to);
      }
    }
    var st = C.status(s2);
    return base + (st === 'checkmate' ? '#' : C.inCheck(s2) ? '+' : '');
  }

  // ---------------------------------------------------------------- language packs
  var NAME = {
    en: { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' },
    ur: { K: 'کنگ', Q: 'کوئین', R: 'رُک', B: 'بشپ', N: 'نائٹ', P: 'پان' }
  };
  var PLURAL = { K: 'kings', Q: 'queens', R: 'rooks', B: 'bishops', N: 'knights', P: 'pawns' };
  var SIDE = { en: { w: 'White', b: 'Black' }, ur: { w: 'سفید', b: 'کالے' } };
  var UR_L = { a: 'اے', b: 'بی', c: 'سی', d: 'ڈی', e: 'ای', f: 'ایف', g: 'جی', h: 'ایچ' };
  var UR_N = { 1: 'ون', 2: 'ٹو', 3: 'تھری', 4: 'فور', 5: 'فائیو', 6: 'سکس', 7: 'سیون', 8: 'ایٹ' };
  var EN_NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  var UR_NUM = ['صفر', 'ایک', 'دو', 'تین', 'چار', 'پانچ', 'چھ', 'سات', 'آٹھ', 'نو', 'دس'];
  function numWord(n, lang) { return lang === 'ur' ? (n >= 0 && n <= 10 ? UR_NUM[n] : 'کئی') : (n >= 0 && n <= 10 ? EN_NUM[n] : String(n)); }
  var ENDER = /[.!?۔؟]$/;

  function fin(text, lang, speech) {
    var out = String(text).replace(/§([a-h])([1-8])§/g, function (m, f, r) {
      if (lang === 'ur') return UR_L[f] + ' ' + UR_N[r];
      return speech ? f + ' ' + r : f + r;
    });
    out = out.replace(/\s+/g, ' ').replace(/\s+([.!?,;:۔،؟])/g, '$1').trim();
    if (lang === 'en') out = out.replace(/([.!?]\s+)([a-z])/g, function (m, x, y) { return x + y.toUpperCase(); });
    if (speech) out = out.replace(/[#+=*_<>\\\/|~^]/g, ' ').replace(/\s+/g, ' ').trim();
    return out;
  }
  function capFirst(s) { return s.charAt(0) === '§' ? s : s.charAt(0).toUpperCase() + s.slice(1); }

  // template fill: {key}, and <masc|fem> chosen by params.g ('m' | 'f')
  function fill(tpl, p, lang) {
    var out = tpl.replace(/<([^|>]*)\|([^>]*)>/g, function (m, a, b) { return p.g === 'f' ? b : a; })
      .replace(/\{(\w+)\}/g, function (m, k) { return p[k] === undefined ? '' : p[k]; });
    return lang === 'en' ? capFirst(out) : out;
  }
  function listJoin(arr, lang) {
    if (arr.length <= 1) return arr.join('');
    var and = lang === 'ur' ? ' اور ' : ' and ', sep = lang === 'ur' ? '، ' : ', ';
    return arr.slice(0, -1).join(sep) + and + arr[arr.length - 1];
  }

  // Phrase helpers (per language).
  function mkLang(lang) {
    var L = {
      lang: lang,
      nm: function (t) { return NAME[lang][t]; },
      pc: function (t) { return lang === 'en' ? 'the ' + NAME.en[t] : NAME.ur[t]; },
      on: function (t, sq) { return lang === 'en' ? 'the ' + NAME.en[t] + ' on ' + S(sq) : S(sq) + ' پر موجود ' + NAME.ur[t]; },
      g: function (t) { return t === 'Q' ? 'f' : 'm'; },
      list: function (a) { return listJoin(a, lang); },
      sqs: function (a) { return listJoin(a.map(S), lang); },
      side: function (c) { return SIDE[lang][c]; },
      owns: function (t, sqsArr) { // "its own pawns on f7 and h7"
        if (lang === 'en') return 'its own ' + (sqsArr.length > 1 ? PLURAL[t] : NAME.en[t]) + ' on ' + L.sqs(sqsArr);
        return L.sqs(sqsArr) + ' پر اپنے ہی ' + NAME.ur[t];
      }
    };
    return L;
  }

  // ---------------------------------------------------------------- text templates
  var TPL = {
    en: {
      headMate: ['{S} to move: find checkmate in {n}.', '{S} to move. Can you spot mate in {n}?'],
      headWin: ['{S} to move: win material.', '{S} to move. Find the tactic that wins material.'],
      mvPlain: ['{P} goes to {to}.', '{P} moves to {to}.', 'Move {P} to {to}.'],
      mvCap: ['{P} takes {X} on {to}.', '{P} captures {X} on {to}.'],
      mvEp: ['{P} captures en passant on {to}, removing the pawn on {cap}.'],
      mvPromo: ['The pawn reaches {to} and promotes to {N}.', 'The pawn promotes to {N} on {to}.'],
      mvPromoCap: ['The pawn takes {X} on {to} and promotes to {N}.', 'The pawn captures {X} on {to} and becomes {N}.'],
      mvCastleK: ['{Sd} castles kingside.'], mvCastleQ: ['{Sd} castles queenside.'],
      alsoCheck: ['It comes with check, too.', 'And it is check as well.'],
      check: ['That is check.', 'It gives check, so the king must respond.', 'Check!'],
      dcheck: ['It is a double check: {A} and {B} attack the king at once, so the king has to move.', 'Double check! {A} and {B} both attack the king, and only a king move can answer that.'],
      dscheck: ['Moving away uncovers {A}, which gives check: a discovered check.', 'That is a discovered check: {A} now attacks the king.'],
      fork: ['It forks {T}: both are attacked at once and one of them will fall.', 'A fork! {P} attacks {T} at the same time.'],
      forkK: ['It checks the king and attacks {T} at the same time, a fork, so that piece is lost next.', 'A fork: check on the king and an attack on {T}.'],
      pin: ['{X} is pinned to {Y}: if it moves, {Sl} wins {Y}.', 'It pins {X} against {Y}, so that piece cannot move freely.'],
      pinK: ['{X} is pinned against the king, so it cannot legally move.', 'It pins {X} to the king: that piece is frozen.'],
      skewer: ['It is a skewer: {X} has to move, and then {Sl} wins {Y} behind it.', 'A skewer! {X} is attacked, and {Y} is lined up behind it.'],
      disc: ['Moving away also opens the line for {Sl}, which now attacks {T}: a discovered attack.', 'It uncovers {Sl}, creating a discovered attack on {T}.'],
      sac: ['It is a sacrifice: {P} is worth more than what it takes, but the follow-up is decisive.', 'A sacrifice! Giving up {P} here opens the way for what comes next.'],
      sacRecap: ['After {Q} takes, {R} recaptures on {to}, and that is the point of the sacrifice.', 'Once {Q} takes, {R} takes back on {to} and the sacrifice pays off.'],
      race: ['Keep pushing: the pawn is racing to promote.', 'The pawn marches on towards promotion.'],
      sacDecoy: ['The king is forced to capture and gets dragged to {to}, right into the attack.', 'Taking is forced, and it lures the king to {to}, where it is exposed.'],
      sacDefl: ['Taking it pulls {D} away from guarding {g}: a deflection.', 'It deflects {D}, which was guarding {g}.'],
      removeDef: ['That removes {D}, the defender of {t}.', 'It eliminates the guard of {t}, so that piece falls next.'],
      free: ['That piece was undefended, so it is a free capture.', 'Nothing was protecting it.'],
      threat: ['It threatens checkmate with {M}.', 'Now {M} would be checkmate, and the opponent must stop it.'],
      restrict: ['It takes away escape squares from the king.', 'The king has less room to run now.'],
      attack: ['It attacks {T}.', 'Now {T} is under attack.'],
      mateWord: ['Checkmate!', 'That is checkmate!', 'Checkmate, the king has no escape.'],
      patLine: ['It is {pat}.', 'This pattern is called {pat}.'],
      opOnly: ['{O} has only one legal move: {A}.', '{O} is forced: the only legal move is {A}.'],
      opCheck: ['{O} must get out of check: {A}.', 'The check has to be answered, so {A}.'],
      opBest: ['{O} defends with the best try: {A}.', '{O} responds: {A}.'],
      actKing: ['the king steps to {to}'], actKingCap: ['the king takes {X} on {to}'],
      actCap: ['{P} takes {X} on {to}'], actBlock: ['{P} blocks on {to}'], actPlain: ['{P} goes to {to}'],
      actPromo: ['the pawn promotes on {to}'],
      tailMate: ['But it walks into mate.', 'It does not help: mate follows.'],
      tailAll: ['Anything else would allow mate in one.', 'Every other move allows an immediate mate.'],
      tailBait: ['It takes the offered piece, which is exactly what you wanted.'],
      cOne: 'The king on {k} is in check from {C}.',
      cTwo: 'The king on {k} is in check from both {C} and {C2}.',
      protC: '{C} is protected by {D}, so the king cannot capture it.',
      noBlock: 'Nothing can capture the checking piece or block the line.',
      noBlockN: 'A knight check cannot be blocked and nothing can take the knight.',
      noCap: 'Nothing can capture it.',
      escHead: 'Every escape square is taken: ',
      escCov: '{sq} {be} covered by {A}', escOwn: '{sq} {be} blocked by {grp}', escGuard: '{sq} {be} guarded: the piece there is protected by {D}',
      be1: 'is', be2: 'are',
      dbl: 'Two pieces check at once, so the only answer would be a king move.',
      teach: {
        smothered: 'In a smothered mate the king is boxed in by its own pieces, so even a lone knight check cannot be answered.',
        arabian: 'In the Arabian mate the rook checks next to the cornered king and the knight guards the rook.',
        anastasia: 'In Anastasia\'s mate the knight seals the escape squares on one side, the rook checks along the edge, and the king\'s own piece blocks the way.',
        boden: 'In Boden\'s mate two bishops on crossing diagonals attack the king while its own pieces block the escape.',
        epaulette: 'In the epaulette mate the king\'s own pieces on both sides look like shoulder pads and leave it nowhere to go.',
        hook: 'In the hook mate the rook checks, the knight guards the rook, and a pawn guards the knight.',
        opera: 'In the opera mate the rook checks next to the king and a bishop guards the rook.',
        dovetail: 'In the dovetail mate the queen checks diagonally, protected by a friend, while the king\'s own pieces block the other squares.',
        ladder: 'In a ladder mate two heavy pieces take turns on neighbouring lines and herd the king to the edge, where it has no way out.',
        backrank: 'In a back-rank mate the king is stuck on its home rank behind its own pawns, so a rook or queen on that rank is deadly.',
        kiss: 'In a queen and king mate the queen sits next to the enemy king and is protected by your own king, so it cannot be taken.',
        dcheck: 'A double check cannot be blocked or captured, which is why only a king move can answer it.',
        dscheck: 'In a discovered check one piece moves away and the piece behind it gives the check.',
        generic: 'The check cannot be parried and the king has no safe square.'
      },
      patPhrase: { smothered: 'a smothered mate', arabian: 'an Arabian mate', anastasia: 'Anastasia\'s mate', boden: 'Boden\'s mate', epaulette: 'an epaulette mate', hook: 'a hook mate', opera: 'an opera mate', dovetail: 'a dovetail mate', ladder: 'a ladder mate', backrank: 'a back-rank mate', kiss: 'a queen and king mate', dcheck: 'a double-check mate', dscheck: 'a discovered-check mate', promo: 'a promotion mate', ep: 'an en passant mate', generic: 'a {p} mate' },
      patName: { smothered: 'Smothered mate', arabian: 'Arabian mate', anastasia: 'Anastasia\'s mate', boden: 'Boden\'s mate', epaulette: 'Epaulette mate', hook: 'Hook mate', opera: 'Opera mate', dovetail: 'Dovetail mate', ladder: 'Ladder mate', backrank: 'Back-rank mate', kiss: 'Queen and king mate', dcheck: 'Double check', dscheck: 'Discovered check', promo: 'Promotion mate', ep: 'En passant mate', generic: '{p} mate', queenSup: 'Queen-supported mate',
        fork: 'Fork', pin: 'Pin', skewer: 'Skewer', disc: 'Discovered attack', sac: 'Sacrifice', defl: 'Deflection', decoy: 'Decoy', removeDef: 'Removing the defender', promoT: 'Promotion', win: 'Winning material' },
      sumMate: ['{ac} {teach} Great job finding it!', '{ac} {teach} Nicely done, you can use this pattern in your own games.'],
      sumMateShort: ['{ac} Great job finding it!'],
      sumWin: ['{what} {key} Nice work!', '{what} {key} Well spotted, that wins material.'],
      gain: 'By the end of the line {S} has won {won}{lost}, a net gain of about {n} points.',
      gainPromo: 'By the end of the line {S} has promoted a pawn to a new {N}, a gain of about {n} points.',
      gainEven: 'By the end of the line {S} comes out ahead in the position.',
      lostPart: ' and given up {lost}', wonNone: 'material',
      keyTheme: { fork: 'The key tactic is a fork.', pin: 'The key tactic is a pin.', skewer: 'The key tactic is a skewer.', discoveredAttack: 'The key tactic is a discovered attack.', hangingPiece: 'The opponent left a piece undefended.', trappedPiece: 'The key idea is trapping a piece.', attraction: 'The key idea is to lure a piece onto a bad square.', deflection: 'The key idea is deflection: pulling a defender away.', sacrifice: 'The key idea is a sacrifice.', promotion: 'The key idea is promoting a pawn.', advancedPawn: 'The key idea is an advanced pawn.', zugzwang: 'The key idea is zugzwang.', defensiveMove: 'The key idea is accurate defence.', exposedKing: 'The opponent king is exposed.', intermezzo: 'The key idea is an in-between move.', capturingDefender: 'The key idea is removing the defender.', clearance: 'The key idea is clearing a line.', quietMove: 'The key idea is a calm move: no check and no capture.', xRayAttack: 'The key idea is an x-ray attack.' },
      keyNone: 'Look for forcing moves: checks, captures and threats.'
    },
    ur: {
      headMate: ['{S} کی باری ہے: {n} چال میں چیک میٹ تلاش کریں۔', '{S} کی باری ہے۔ کیا آپ {n} چال میں چیک میٹ دیکھ سکتے ہیں؟'],
      headWin: ['{S} کی باری ہے: مہرے جیتنے کی چال تلاش کریں۔', '{S} کی باری ہے۔ وہ چال ڈھونڈیں جس سے مہرہ جیتا جا سکے۔'],
      mvPlain: ['{P} {to} پر جات<ا|ی> ہے۔', '{P} کو {to} پر لے جائیں۔'],
      mvCap: ['{P} {to} پر موجود {X} کو لے لیت<ا|ی> ہے۔', '{P} {to} پر {X} کو کیپچر کرت<ا|ی> ہے۔'],
      mvEp: ['{P} ان پاسنٹ سے {to} پر جا کر {cap} کا پان ہٹا دیتا ہے۔'],
      mvPromo: ['پان {to} پر پہنچ کر {N} بن جاتا ہے۔', 'پان {to} پر پروموشن لے کر {N} بنتا ہے۔'],
      mvPromoCap: ['پان {to} پر {X} کو لے کر {N} بن جاتا ہے۔'],
      mvCastleK: ['{Sd} کنگ کی طرف کاسلنگ کرتا ہے۔'], mvCastleQ: ['{Sd} کوئین کی طرف کاسلنگ کرتا ہے۔'],
      alsoCheck: ['ساتھ ہی چیک بھی ہے۔'],
      check: ['یہ چیک ہے۔', 'چیک! کنگ کو جواب دینا ہوگا۔'],
      dcheck: ['یہ ڈبل چیک ہے: {A} اور {B} دونوں ایک ساتھ کنگ پر حملہ کرتے ہیں، اس لیے کنگ کو ہٹنا پڑے گا۔'],
      dscheck: ['ہٹنے سے {A} کا راستہ کھل جاتا ہے اور چیک ہو جاتا ہے، یعنی ڈسکورڈ چیک۔'],
      fork: ['یہ فورک ہے: {T} پر ایک ہی وقت میں حملہ ہے اور ایک مہرہ ضرور جائے گا۔', 'فورک! {P} ایک ساتھ {T} پر حملہ کرت<ا|ی> ہے۔'],
      forkK: ['چیک کے ساتھ ساتھ {T} پر بھی حملہ ہے، یعنی فورک۔ وہ مہرہ اگلی چال میں جاتا ہے۔'],
      pin: ['{X} پن ہو گیا ہے: اگر یہ ہٹا تو {Sl} {Y} کو لے لے گا۔'],
      pinK: ['{X} کنگ کے سامنے پن ہے، اس لیے یہ چل ہی نہیں سکتا۔'],
      skewer: ['یہ اسکیور ہے: {X} کو ہٹنا پڑے گا اور پھر پیچھے موجود {Y} ہاتھ سے جائے گا۔'],
      disc: ['ہٹنے سے {Sl} کا راستہ کھلتا ہے اور {T} پر حملہ ہو جاتا ہے، یعنی ڈسکورڈ اٹیک۔'],
      sac: ['یہ قربانی ہے: {P} دے کر آگے کی فیصلہ کن چال کا راستہ کھلتا ہے۔', 'قربانی! یہاں {P} دینے سے اگلی چال آسان ہو جاتی ہے۔'],
      sacRecap: ['{Q} کے لینے کے بعد {R} {to} پر واپس لے لیتا ہے، اور یہی قربانی کا مقصد ہے۔'],
      race: ['پان کو آگے بڑھاتے رہیں، وہ پروموشن کی دوڑ میں ہے۔'],
      sacDecoy: ['کنگ کو لینا پڑتا ہے اور وہ کھنچ کر {to} پر حملے کی زد میں آ جاتا ہے۔'],
      sacDefl: ['لینے سے {D} اپنی جگہ سے ہٹ جاتا ہے جو {g} کی حفاظت کر رہا تھا، یعنی ڈیفلیکشن۔'],
      removeDef: ['اس سے {t} کی حفاظت کرنے والا {D} ہٹ جاتا ہے۔', '{t} کا محافظ ختم ہو گیا، اب وہ مہرہ گرے گا۔'],
      free: ['اس مہرے کی کوئی حفاظت نہیں کر رہا تھا، یہ مفت کیپچر ہے۔'],
      threat: ['اب {M} سے چیک میٹ کا خطرہ ہے۔'],
      restrict: ['کنگ کے بھاگنے کی جگہیں کم ہو جاتی ہیں۔'],
      attack: ['اب {T} پر حملہ ہے۔'],
      mateWord: ['چیک میٹ!', 'یہ چیک میٹ ہے!'],
      patLine: ['یہ {pat} ہے۔'],
      opOnly: ['{O} کے پاس صرف ایک ہی جائز چال ہے: {A}۔'],
      opCheck: ['{O} کو چیک سے نکلنا ہے: {A}۔'],
      opBest: ['{O} کی بہترین دفاعی کوشش یہ ہے: {A}۔'],
      actKing: ['کنگ {to} پر چلا جاتا ہے'], actKingCap: ['کنگ {to} پر موجود {X} کو لے لیتا ہے'],
      actCap: ['{P} {to} پر {X} کو لے لیت<ا|ی> ہے'], actBlock: ['{P} {to} پر آ کر راستہ روکت<ا|ی> ہے'], actPlain: ['{P} {to} پر جات<ا|ی> ہے'],
      actPromo: ['پان {to} پر پروموشن لیتا ہے'],
      tailMate: ['مگر اس سے بچاؤ نہیں ہوتا، چیک میٹ آ جاتا ہے۔'],
      tailAll: ['باقی ہر چال پر فوراً چیک میٹ ہو جاتا ہے۔'],
      tailBait: ['وہ پیش کیا ہوا مہرہ لے لیتا ہے، اور یہی تو ہم چاہتے تھے۔'],
      cOne: '{k} پر کنگ کو {C} سے چیک ہے۔',
      cTwo: '{k} پر کنگ کو {C} اور {C2} دونوں سے چیک ہے۔',
      protC: '{C} کی حفاظت {D} کر رہا ہے، اس لیے کنگ اسے نہیں لے سکتا۔',
      noBlock: 'نہ کوئی مہرہ چیک دینے والے کو لے سکتا ہے اور نہ راستہ روک سکتا ہے۔',
      noBlockN: 'نائٹ کے چیک کا راستہ نہیں روکا جا سکتا اور نائٹ کو کوئی لے بھی نہیں سکتا۔',
      noCap: 'اسے کوئی لے نہیں سکتا۔',
      escHead: 'بھاگنے کی ہر جگہ بند ہے: ',
      escCov: '{sq} {A} کی زد میں {be}', escOwn: '{grp} موجود {be}', escGuard: '{sq} پر موجود مہرے کی {D} حفاظت کر رہا ہے',
      be1: 'ہے', be2: 'ہیں',
      dbl: 'دو مہرے ایک ساتھ چیک دیتے ہیں، اس لیے جواب صرف کنگ کی چال ہو سکتی تھی۔',
      teach: {
        smothered: 'اسموتھرڈ میٹ میں کنگ اپنے ہی مہروں میں گھرا ہوتا ہے، اس لیے اکیلے نائٹ کے چیک کا کوئی جواب نہیں رہتا۔',
        arabian: 'عربین میٹ میں رُک کونے والے کنگ کے ساتھ چیک دیتا ہے اور نائٹ رُک کی حفاظت کرتا ہے۔',
        anastasia: 'اناستاسیا میٹ میں نائٹ ایک طرف کی جگہیں بند کرتا ہے، رُک کنارے پر چیک دیتا ہے اور کنگ کا اپنا مہرہ راستہ روکتا ہے۔',
        boden: 'بوڈن میٹ میں دو بشپ کراس ہوتی ہوئی لکیروں سے حملہ کرتے ہیں اور کنگ کے اپنے مہرے راستہ روکتے ہیں۔',
        epaulette: 'ایپولیٹ میٹ میں کنگ کے دونوں طرف اس کے اپنے مہرے کندھے کی پٹیوں کی طرح کھڑے ہوتے ہیں اور کنگ کہیں نہیں جا سکتا۔',
        hook: 'ہک میٹ میں رُک چیک دیتا ہے، نائٹ رُک کی اور پان نائٹ کی حفاظت کرتا ہے۔',
        opera: 'اوپیرا میٹ میں رُک کنگ کے ساتھ چیک دیتا ہے اور بشپ رُک کی حفاظت کرتا ہے۔',
        dovetail: 'ڈوو ٹیل میٹ میں کوئین ترچھا چیک دیتی ہے، ایک ساتھی اس کی حفاظت کرتا ہے اور کنگ کے اپنے مہرے باقی جگہیں بند کرتے ہیں۔',
        ladder: 'لیڈر میٹ میں دو بھاری مہرے ساتھ ساتھ کی لکیروں پر باری باری کنگ کو کنارے تک دھکیلتے ہیں جہاں کوئی راستہ نہیں بچتا۔',
        backrank: 'بیک رینک میٹ میں کنگ اپنی آخری قطار میں اپنے ہی پانوں کے پیچھے پھنسا ہوتا ہے، اس لیے اس قطار پر رُک یا کوئین جان لیوا ہوتا ہے۔',
        kiss: 'کوئین اور کنگ کے میٹ میں کوئین دشمن کنگ کے ساتھ بیٹھتی ہے اور آپ کا اپنا کنگ اس کی حفاظت کرتا ہے، اس لیے اسے لیا نہیں جا سکتا۔',
        dcheck: 'ڈبل چیک کو نہ روکا جا سکتا ہے نہ لیا جا سکتا ہے، اسی لیے صرف کنگ کی چال جواب ہو سکتی ہے۔',
        dscheck: 'ڈسکورڈ چیک میں ایک مہرہ ہٹتا ہے اور اس کے پیچھے والا مہرہ چیک دیتا ہے۔',
        generic: 'چیک کا کوئی جواب نہیں اور کنگ کے لیے کوئی محفوظ جگہ نہیں۔'
      },
      patPhrase: { smothered: 'اسموتھرڈ میٹ', arabian: 'عربین میٹ', anastasia: 'اناستاسیا میٹ', boden: 'بوڈن میٹ', epaulette: 'ایپولیٹ میٹ', hook: 'ہک میٹ', opera: 'اوپیرا میٹ', dovetail: 'ڈوو ٹیل میٹ', ladder: 'لیڈر میٹ', backrank: 'بیک رینک میٹ', kiss: 'کوئین اور کنگ کا میٹ', dcheck: 'ڈبل چیک میٹ', dscheck: 'ڈسکورڈ چیک میٹ', promo: 'پروموشن میٹ', ep: 'ان پاسنٹ میٹ', generic: '{p} کا میٹ' },
      patName: { smothered: 'اسموتھرڈ میٹ', arabian: 'عربین میٹ', anastasia: 'اناستاسیا میٹ', boden: 'بوڈن میٹ', epaulette: 'ایپولیٹ میٹ', hook: 'ہک میٹ', opera: 'اوپیرا میٹ', dovetail: 'ڈوو ٹیل میٹ', ladder: 'لیڈر میٹ', backrank: 'بیک رینک میٹ', kiss: 'کوئین اور کنگ کا میٹ', dcheck: 'ڈبل چیک', dscheck: 'ڈسکورڈ چیک', promo: 'پروموشن میٹ', ep: 'ان پاسنٹ میٹ', generic: '{p} کا میٹ', queenSup: 'کوئین کی مدد سے میٹ',
        fork: 'فورک', pin: 'پن', skewer: 'اسکیور', disc: 'ڈسکورڈ اٹیک', sac: 'قربانی', defl: 'ڈیفلیکشن', decoy: 'ڈیکوئے', removeDef: 'محافظ کو ہٹانا', promoT: 'پروموشن', win: 'مہرے جیتنا' },
      sumMate: ['{ac} {teach} شاباش، آپ نے کمال کر دیا!', '{ac} {teach} بہت خوب، یہ انداز اپنے کھیل میں بھی آزمائیں۔'],
      sumMateShort: ['{ac} شاباش، آپ نے کمال کر دیا!'],
      sumWin: ['{what} {key} شاباش!', '{what} {key} بہت خوب نظر ڈالی!'],
      gain: 'لائن کے آخر تک {S} نے {won} جیتا{lost}، یعنی تقریباً {n} پوائنٹ کا فائدہ۔',
      gainPromo: 'لائن کے آخر تک {S} کا پان نیا {N} بن جاتا ہے، یعنی تقریباً {n} پوائنٹ کا فائدہ۔',
      gainEven: 'لائن کے آخر تک {S} کی پوزیشن بہتر ہو جاتی ہے۔',
      lostPart: ' اور {lost} دیا', wonNone: 'مہرے',
      keyTheme: { fork: 'اصل چال فورک ہے۔', pin: 'اصل چال پن ہے۔', skewer: 'اصل چال اسکیور ہے۔', discoveredAttack: 'اصل چال ڈسکورڈ اٹیک ہے۔', hangingPiece: 'مخالف نے ایک مہرہ بغیر حفاظت کے چھوڑ دیا تھا۔', trappedPiece: 'اصل خیال مہرے کو پھنسانا ہے۔', attraction: 'اصل خیال مہرے کو غلط جگہ کھینچ لانا ہے۔', deflection: 'اصل خیال ڈیفلیکشن ہے، یعنی محافظ کو ہٹانا۔', sacrifice: 'اصل خیال قربانی ہے۔', promotion: 'اصل خیال پان کو پروموشن دلانا ہے۔', advancedPawn: 'اصل خیال آگے بڑھا ہوا پان ہے۔', zugzwang: 'اصل خیال زوگ زوانگ ہے۔', defensiveMove: 'اصل خیال درست دفاع ہے۔', exposedKing: 'مخالف کا کنگ کھلا ہوا ہے۔', intermezzo: 'اصل خیال درمیانی چال ہے۔', capturingDefender: 'اصل خیال محافظ کو ہٹانا ہے۔', clearance: 'اصل خیال لکیر صاف کرنا ہے۔', quietMove: 'اصل خیال ایک خاموش چال ہے۔', xRayAttack: 'اصل خیال ایکس رے اٹیک ہے۔' },
      keyNone: 'ایسی چالیں دیکھیں جو مجبور کریں: چیک، کیپچر اور خطرے۔'
    }
  };

  // ---------------------------------------------------------------- engine facts
  function parseLine(p) {
    var C = eng(), s = C.fromFEN(p.fen), states = [s], mv = [], ok = true;
    for (var i = 0; i < p.moves.length; i++) {
      var u = String(p.moves[i]).toLowerCase(), lg = C.legal(s), m = null;
      for (var j = 0; j < lg.length; j++) if (uciOf(lg[j]).toLowerCase() === u) { m = lg[j]; break; }
      if (!m) { ok = false; mv.push(null); break; }
      var s2 = C.apply(s, m);
      mv.push({ m: m, legal: lg, san: sanOf(s, m, lg, s2), piece: s.board[m.from], cap: m.flag === 'ep' ? opp(s.turn) + 'P' : s.board[m.to] });
      states.push(s2); s = s2;
    }
    return { states: states, mv: mv, ok: ok };
  }

  function neighbors(sq) {
    var r = sq >> 3, c = sq & 7, out = [];
    for (var a = -1; a <= 1; a++) for (var d = -1; d <= 1; d++) if ((a || d) && inB(r + a, c + d)) out.push((r + a) * 8 + c + d);
    return out;
  }
  var cheb = function (a, b) { return Math.max(Math.abs((a >> 3) - (b >> 3)), Math.abs((a & 7) - (b & 7))); };

  // Pins/skewers on the enemy by `me` sliders: [{key, sl, x, y, kind}]
  function lineRelations(b, me) {
    var en = opp(me), out = [];
    for (var sq = 0; sq < 64; sq++) {
      var p = b[sq]; if (!p || p[0] !== me || 'BRQ'.indexOf(p[1]) < 0) continue;
      var ds = dirsOf(p[1]);
      for (var i = 0; i < ds.length; i++) {
        var ray = rayFrom(b, sq, ds[i][0], ds[i][1]);
        var x = ray.length ? ray[ray.length - 1] : -1;
        if (x < 0 || !b[x] || b[x][0] !== en) continue;
        // continue behind x
        var r = (x >> 3) + ds[i][0], c = (x & 7) + ds[i][1], y = -1;
        while (inB(r, c)) { if (b[r * 8 + c]) { y = r * 8 + c; break; } r += ds[i][0]; c += ds[i][1]; }
        if (y < 0 || b[y][0] !== en) continue;
        var tx = b[x][1], ty = b[y][1], kind = null;
        if (tx === 'K') kind = VAL[ty] >= 300 ? 'skewer' : null;
        else if (ty === 'K') kind = 'pinK';
        else if (VAL[ty] - VAL[tx] >= 200) kind = 'pin';
        else if (VAL[tx] - VAL[ty] >= 200 && VAL[ty] >= 300) kind = 'skewer';
        if (kind) out.push({ key: sq + '-' + x + '-' + y, sl: sq, x: x, y: y, kind: kind });
      }
    }
    return out;
  }

  function solverFacts(P, i) {
    var C = eng(), s = P.states[i], s2 = P.states[i + 1], info = P.mv[i], m = info.m;
    var b = s.board, b2 = s2.board, me = s.turn, en = opp(me), p = b[m.from], t = p[1];
    var f = { me: me, en: en, p: p, t: t, to: m.to, from: m.from, cap: info.cap, m: m };
    f.status = C.status(s2); f.check = C.inCheck(s2); f.mate = f.status === 'checkmate';
    f.promo = m.promo ? m.promo.toUpperCase() : null; f.castle = m.flag === 'castleK' ? 'K' : m.flag === 'castleQ' ? 'Q' : null; f.ep = m.flag === 'ep';
    f.capSq = f.ep ? (m.from >> 3) * 8 + (m.to & 7) : m.to;
    var ek = C.kingSq(b2, en);
    f.checkers = f.check ? C.attackersOf(b2, ek, me) : [];
    f.double = f.checkers.length > 1;
    f.disc = f.checkers.length > 0 && f.checkers.some(function (c) { return c.sq !== m.to; }) && !f.castle;
    f.discOnly = f.disc && !f.checkers.some(function (c) { return c.sq === m.to; });
    f.ekSq = ek;
    // forks
    var tgt = [], kingHit = false;
    pieceAttacks(b2, m.to).forEach(function (q) {
      var x = b2[q]; if (!x || x[0] !== en) return;
      if (x[1] === 'K') { kingHit = true; return; }
      var hanging = C.attackersOf(b2, q, en).length === 0;
      if (VAL[x[1]] >= 300 && (VAL[x[1]] > VAL[b2[m.to][1]] || hanging)) tgt.push(q);
    });
    f.forkT = tgt; f.forkK = kingHit && f.check && !f.promo;
    f.fork = (tgt.length >= 2) || (kingHit && tgt.length >= 1);
    if (f.promo || f.castle) f.fork = false;
    // pins / skewers (new relations)
    var before = {}; lineRelations(b, me).forEach(function (r) { before[r.key] = 1; });
    f.rel = lineRelations(b2, me).filter(function (r) { return !before[r.key] && (r.sl === m.to || true); });
    f.rel.sort(function (a, c) { return (VAL[b2[c.y][1]] || 20000) - (VAL[b2[a.y][1]] || 20000); });
    f.relPrimary = f.rel.filter(function (r) { return r.kind !== 'skewer' || b2[r.x][1] !== 'K' ? true : true; })[0] || null;
    // discovered attacks by other sliders
    f.discAtk = null;
    for (var sq = 0; sq < 64 && !f.discAtk; sq++) {
      var q = b2[sq]; if (!q || q[0] !== me || 'BRQ'.indexOf(q[1]) < 0 || sq === m.to) continue;
      var was = pieceAttacks(b, sq), now = pieceAttacks(b2, sq);
      var fresh = now.filter(function (z) { return was.indexOf(z) < 0 && b2[z] && b2[z][0] === en && b2[z][1] !== 'K' && (VAL[b2[z][1]] >= 300 || C.attackersOf(b2, z, en).length === 0); });
      if (fresh.length) f.discAtk = { sl: sq, T: fresh };
    }
    // sacrifice
    var capVal = f.cap ? VAL[f.cap[1]] : 0;
    var recaps = C.legal(s2).filter(function (o) { return o.to === m.to; });
    var landed = b2[m.to];
    f.recapturable = recaps.length > 0;
    f.sac = !f.promo && !f.castle && t !== 'K' && recaps.length > 0 && (VAL[landed[1]] - capVal >= 200 || (capVal === 0 && VAL[landed[1]] >= 100 && !C.attackersOf(b2, m.to, me).length && !f.check && false));
    if (!f.sac && !f.promo && !f.castle && t !== 'K' && recaps.length > 0 && capVal === 0 && VAL[landed[1]] >= 300 && C.attackersOf(b2, m.to, me).length === 0) f.sac = true;
    f.free = !!f.cap && C.attackersOf(b, m.to, en).length === 0 && f.cap[1] !== 'P' && !f.ep;
    // what the opponent does next
    var rep = P.mv[i + 1] && P.mv[i + 1].m ? P.mv[i + 1] : null, nxt = P.mv[i + 2] && P.mv[i + 2].m ? P.mv[i + 2] : null;
    f.rep = rep; f.nxt = nxt;
    f.decoy = false; f.defl = null;
    if (rep && rep.m.to === m.to && f.sac) {
      if (rep.piece[1] === 'K') f.decoy = true;
      else if (nxt) {
        var before2 = pieceAttacks(b2, rep.m.from), after2 = pieceAttacks(P.states[i + 2].board, rep.m.to);
        var cands = nxt.m.to === m.to ? [] : [nxt.m.to]; if (P.states[i + 3] && C.status(P.states[i + 3]) === 'checkmate') cands = cands.concat(neighbors(C.kingSq(P.states[i + 2].board, en)));
        var lost = before2.filter(function (z) { return after2.indexOf(z) < 0 && cands.indexOf(z) >= 0; });
        if (lost.length) f.defl = { D: rep.piece[1], sq: lost[0] };
      }
    }
    f.removeDef = null;
    if (f.cap && nxt && nxt.cap && nxt.m.to !== m.to && !f.ep) {
      var guarded = pieceAttacks(b, m.to);
      if (guarded.indexOf(nxt.m.to) >= 0 && P.states[i + 2].board[nxt.m.to] && P.states[i + 2].board[nxt.m.to][0] === en) f.removeDef = { D: f.cap[1], t: nxt.m.to };
    }
    // threat of mate
    f.threat = null;
    if (!f.check && nxt && P.states[i + 3] && C.status(P.states[i + 3]) === 'checkmate' && i + 3 === P.mv.length) f.threat = { t: nxt.piece[1], to: nxt.m.to };
    // restricts king
    var kMoves = function (st) { var n = 0; C.legal({ board: st.board, turn: en, castle: st.castle, ep: -1 }).forEach(function (o) { if (st.board[o.from][1] === 'K') n++; }); return n; };
    f.restrict = !f.check && !f.mate && kMoves({ board: b, castle: s.castle }) > kMoves(s2) && kMoves(s2) <= 2;
    // new threats
    f.attacks = [];
    if (!f.check && !f.promo) pieceAttacks(b2, m.to).forEach(function (q) { var x = b2[q]; if (x && x[0] === en && x[1] !== 'K' && (VAL[x[1]] > VAL[b2[m.to][1]] || C.attackersOf(b2, q, en).length === 0) && !(b[m.from] && pieceAttacks(b, m.from).indexOf(q) >= 0)) f.attacks.push(q); });
    return f;
  }

  // ---- mate analysis
  function mateInfo(P, i) {
    var C = eng(), s = P.states[i], s2 = P.states[i + 1], info = P.mv[i], m = info.m, b = s2.board;
    var mated = s2.turn, a = opp(mated), ksq = C.kingSq(b, mated), kr = ksq >> 3, kc = ksq & 7;
    var checkers = C.attackersOf(b, ksq, a);
    var bNo = b.slice(); bNo[ksq] = null;
    var nb = neighbors(ksq).map(function (q) {
      var occ = b[q], rec = { sq: q, occ: occ, by: [] };
      if (occ && occ[0] === mated) rec.kind = 'own';
      else { rec.by = C.attackersOf(bNo, q, a); rec.kind = !rec.by.length ? 'free' : occ ? 'guarded' : 'covered'; }
      return rec;
    });
    var ck = checkers.filter(function (c) { return c.type !== 'K'; })[0] || checkers[0];
    var X = { mated: mated, atk: a, ksq: ksq, checkers: checkers, ck: ck, nb: nb, move: m, promo: !!m.promo, ep: m.flag === 'ep' };
    X.double = checkers.length > 1;
    X.disc = checkers.length === 1 && ck.sq !== m.to && !m.flag;
    var ownCnt = nb.filter(function (n) { return n.kind === 'own'; }).length;
    var pieces = function (t) { var o = []; for (var q = 0; q < 64; q++) if (b[q] === a + t) o.push(q); return o; };
    var home = mated === 'b' ? 0 : 7, fwdRow = mated === 'b' ? 1 : 6;
    var fwd = nb.filter(function (n) { return (n.sq >> 3) === fwdRow; });
    var adj = ck && cheb(ck.sq, ksq) === 1, orthAdj = adj && ((ck.sq >> 3) === kr || (ck.sq & 7) === kc);
    var knightsA = pieces('N'), bishops = pieces('B'), pawnsA = pieces('P');
    var corner = (kr === 0 || kr === 7) && (kc === 0 || kc === 7);
    var pat = 'generic';
    var protectedByN = ck && C.attackersOf(b, ck.sq, a).filter(function (x) { return x.sq !== ck.sq; });
    var guards = function (types) { return (protectedByN || []).filter(function (x) { return types.indexOf(x.type) >= 0; }); };
    if (checkers.length === 1 && ck.type === 'N' && nb.length && ownCnt === nb.length) pat = 'smothered';
    else if (checkers.length === 1 && ck.type === 'R' && corner && orthAdj && guards(['N']).length) pat = 'arabian';
    else if (checkers.length === 1 && (ck.type === 'R' || ck.type === 'Q') && (kc === 0 || kc === 7) && !corner && (ck.sq & 7) === kc && knightsA.some(function (q) { return pieceAttacks(b, q).some(function (z) { return neighbors(ksq).indexOf(z) >= 0; }); }) && nb.some(function (n) { return n.kind === 'own' && (n.sq >> 3) === kr; })) pat = 'anastasia';
    else if (checkers.length === 1 && ck.type === 'B' && bishops.length >= 2 && nb.some(function (n) { return n.kind === 'own'; }) && nb.every(function (n) { return n.kind === 'own' || n.by.every(function (x) { return x.type === 'B'; }); }) && nb.some(function (n) { return n.by.some(function (x) { return x.type === 'B' && x.sq !== ck.sq; }); })) pat = 'boden';
    else if (checkers.length === 1 && ck.type === 'R' && orthAdj && guards(['N']).length && guards(['N']).some(function (g) { return pawnsA.some(function (q) { return pieceAttacks(b, q).indexOf(g.sq) >= 0; }); })) pat = 'hook';
    else if (checkers.length === 1 && ck.type === 'R' && orthAdj && (ck.sq >> 3) === home && guards(['B']).length) pat = 'opera';
    else if (checkers.length === 1 && ck.type === 'Q' && adj && !orthAdj && guards(['B', 'R', 'N', 'P', 'Q', 'K']).length && ownCnt >= 2 && nb.every(function (n) { return n.kind === 'own' || n.by.some(function (x) { return x.sq === ck.sq; }); })) pat = 'dovetail';
    else if (checkers.length === 1 && (ck.type === 'Q' || ck.type === 'R') && kc >= 1 && kc <= 6 && kr === home && nb.filter(function (n) { return (n.sq >> 3) === kr && n.kind === 'own'; }).length === 2 && nb.every(function (n) { return n.kind === 'own' || n.kind === 'covered'; }) && (ck.sq & 7) === kc) pat = 'epaulette';
    else if (checkers.length === 1 && (ck.type === 'R' || ck.type === 'Q') && ladderOk(b, X, ck, kr, kc)) pat = 'ladder';
    else if (checkers.length === 1 && kr === home && (ck.type === 'R' || ck.type === 'Q') && (ck.sq >> 3) === kr && fwd.length && fwd.every(function (n) { return n.kind === 'own'; })) pat = 'backrank';
    else if (checkers.length === 1 && ck.type === 'Q' && adj && C.attackersOf(b, ck.sq, a).some(function (x) { return x.type === 'K'; })) pat = 'kiss';
    else if (X.double) pat = 'dcheck';
    else if (X.disc) pat = 'dscheck';
    X.pat = pat; X.tags = [];
    if (X.double && pat !== 'dcheck') X.tags.push('dcheck');
    if (X.disc && pat !== 'dscheck') X.tags.push('dscheck');
    if (X.promo) X.tags.push('promo');
    if (X.ep) X.tags.push('ep');
    X.protectors = protectedByN || [];
    X.board = b;
    return X;
  }
  function ladderOk(b, X, ck, kr, kc) {
    var edgeRow = (kr === 0 || kr === 7), edgeCol = (kc === 0 || kc === 7);
    var test = function (horizontal) {
      var inward = horizontal ? (kr === 0 ? 1 : -1) : (kc === 0 ? 1 : -1);
      var fw = X.nb.filter(function (n) { return horizontal ? (n.sq >> 3) === kr + inward : (n.sq & 7) === kc + inward; });
      if (!fw.length) return false;
      if ((horizontal ? (ck.sq >> 3) !== kr : (ck.sq & 7) !== kc)) return false;
      return fw.every(function (n) { return n.kind === 'covered' && n.by.some(function (x) { return (x.type === 'R' || x.type === 'Q') && x.sq !== ck.sq && (horizontal ? (x.sq >> 3) === kr + inward : (x.sq & 7) === kc + inward); }); });
    };
    return (edgeRow && test(true)) || (edgeCol && test(false));
  }

  // ---------------------------------------------------------------- composing
  function Writer(L, seed) {
    var T = TPL[L.lang];
    var w = {
      pick: function (key, salt) { var a = T[key]; return a[(seed + (salt || 0) * 7919) % a.length]; },
      say: function (key, params, salt) { return fill(w.pick(key, salt), params, L.lang); }
    };
    return w;
  }

  function actPhrase(L, w, ctxState, info, salt) {
    var m = info.m, p = info.piece, t = p[1], b = ctxState.board, to = S(m.to);
    var prm = { P: L.pc(t), to: to, g: L.g(t), X: info.cap ? L.pc(info.cap[1]) : '' };
    if (t === 'K' && info.cap) return w.say('actKingCap', prm, salt).replace(/^./, function (c) { return c.toLowerCase(); });
    if (t === 'K' && !m.flag) return w.say('actKing', prm, salt).replace(/^./, function (c) { return c.toLowerCase(); });
    if (m.promo) return w.say('actPromo', prm, salt).replace(/^./, function (c) { return c.toLowerCase(); });
    if (info.cap) return w.say('actCap', prm, salt).replace(/^./, function (c) { return c.toLowerCase(); });
    return w.say(ctxState.blocks ? 'actBlock' : 'actPlain', prm, salt).replace(/^./, function (c) { return c.toLowerCase(); });
  }

  function mainMoveText(L, w, f, salt) {
    var prm = { P: L.pc(f.t), to: S(f.to), g: L.g(f.t), X: f.cap ? L.pc(f.cap[1]) : '', Sd: L.side(f.me), N: f.promo ? (L.lang === 'en' ? 'a ' + NAME.en[f.promo] : NAME.ur[f.promo]) : '', cap: S(f.capSq) };
    if (f.castle) return w.say(f.castle === 'K' ? 'mvCastleK' : 'mvCastleQ', prm, salt);
    if (f.promo) return w.say(f.cap ? 'mvPromoCap' : 'mvPromo', prm, salt);
    if (f.ep) return w.say('mvEp', prm, salt);
    return w.say(f.cap ? 'mvCap' : 'mvPlain', prm, salt);
  }

  function solverStep(P, i, L, w, isLastMate, mi, tags) {
    var f = solverFacts(P, i), b2 = P.states[i + 1].board, info = P.mv[i];
    var parts = [mainMoveText(L, w, f, i)];
    var arrows = [[f.from, f.to]], hl = [f.to];
    var salt = i + 1;
    var on = function (sq) { return L.on(b2[sq][1], sq); };
    var onT = function (sqs) { return L.list(sqs.map(on)); };
    var used = null, E = function (k, pr) { used = k; return w.say(k, pr, salt); };
    var relText = function (r) {
      var xk = b2[r.x], yk = b2[r.y];
      hl.push(r.x, r.y); arrows.push([r.sl, r.x]);
      return E(r.kind === 'pinK' ? 'pinK' : r.kind === 'pin' ? 'pin' : 'skewer', { X: L.on(xk[1], r.x), Y: L.on(yk[1], r.y), Sl: L.on(b2[r.sl][1], r.sl) }, salt);
    };
    if (isLastMate) {
      parts.push(w.say('mateWord', {}, salt));
      var pn = mi.pat === 'generic' ? null : mi.pat;
      var ph = TPL[L.lang].patPhrase;
      var phrase = pn ? ph[pn] : null;
      if (!phrase && mi.ck && mi.ck.type !== 'K' && mi.ck.type !== 'Q' && mi.ck.type !== 'R' && !mi.double && !mi.disc) phrase = ph.generic.replace('{p}', L.lang === 'en' ? NAME.en[mi.ck.type] : NAME.ur[mi.ck.type]);
      if (!phrase && mi.tags.indexOf('promo') >= 0) phrase = ph.promo;
      if (!phrase && mi.ck && L.lang === 'en') phrase = ph.generic.replace('{p}', NAME.en[mi.ck.type]);
      if (!phrase && mi.ck) phrase = ph.generic.replace('{p}', NAME.ur[mi.ck.type]);
      if (phrase) parts.push(w.say('patLine', { pat: phrase }, salt));
      hl = [mi.ksq].concat(mi.checkers.map(function (c) { return c.sq; }));
      mi.checkers.forEach(function (c) { if (c.sq !== f.to) arrows.push([c.sq, mi.ksq]); });
      if (mi.checkers.some(function (c) { return c.sq === f.to; })) arrows.push([f.to, mi.ksq]);
      return { f: f, text: parts.join(' '), arrows: arrows, hl: hl };
    }
    var extra = null, used = null;
    var E = function (k, pr) { used = k; return w.say(k, pr, salt); };
    var A = f.checkers.length ? f.checkers.map(function (c) { return L.on(c.type, c.sq); }) : [];
    if (f.double) { extra = E('dcheck', { A: A[0], B: A[1] }, salt); f.checkers.forEach(function (c) { hl.push(c.sq); arrows.push([c.sq, f.ekSq]); }); }
    else if (f.disc) { extra = E('dscheck', { A: A[0] }, salt); hl.push(f.checkers[0].sq); arrows.push([f.checkers[0].sq, f.ekSq]); }
    else if (f.fork && !(f.sac && f.rep && f.rep.m.to === f.to)) {
      var tl = f.forkT.map(on); if (f.forkK) tl.unshift(L.lang === 'en' ? 'the king' : 'کنگ');
      extra = E(f.forkK ? 'forkK' : 'fork', { T: f.forkK ? L.list(f.forkT.map(on)) : L.list(tl), P: L.pc(f.t), g: L.g(f.t) }, salt);
      f.forkT.forEach(function (q) { hl.push(q); arrows.push([f.to, q]); });
      if (f.forkK) arrows.push([f.to, f.ekSq]);
    } else if (f.sac && f.rep && f.nxt && f.rep.m.to === f.to && f.nxt.m.to === f.to) { extra = E('sacRecap', { Q: L.pc(f.rep.piece[1]), R: L.lang === 'en' ? 'your ' + NAME.en[f.nxt.piece[1]] : (f.nxt.piece[1] === 'Q' ? 'آپ کی ' : 'آپ کا ') + NAME.ur[f.nxt.piece[1]], to: S(f.to) }, salt); }
    else if (f.sac && f.decoy) { extra = E('sacDecoy', { to: S(f.to) }, salt); }
    else if (f.sac && f.defl) { extra = E('sacDefl', { D: L.pc(f.defl.D), g: S(f.defl.sq) }, salt); hl.push(f.defl.sq); }
    else if (f.sac) { extra = E('sac', { P: L.pc(f.t) }, salt); }
    else if (f.removeDef) { extra = E('removeDef', { D: L.pc(f.removeDef.D), t: S(f.removeDef.t) }, salt); hl.push(f.removeDef.t); }
    else if (f.rel.length && f.check && f.rel[0].kind === 'skewer' && b2[f.rel[0].x][1] === 'K') { extra = relText(f.rel[0]); }
    else if (f.check) { extra = E('check', {}, salt); arrows.push([f.to, f.ekSq]); }
    else if (f.rel.length) { extra = relText(f.rel[0]); }
    else if (f.discAtk) { extra = E('disc', { Sl: L.on(b2[f.discAtk.sl][1], f.discAtk.sl), T: onT(f.discAtk.T) }, salt); hl.push(f.discAtk.sl); f.discAtk.T.forEach(function (q) { hl.push(q); arrows.push([f.discAtk.sl, q]); }); }
    else if (f.free) extra = E('free', {}, salt);
    else if (f.threat) { var M = L.lang === 'en' ? NAME.en[f.threat.t] + ' to ' + S(f.threat.to) : S(f.threat.to) + ' پر ' + NAME.ur[f.threat.t]; extra = E('threat', { M: M }, salt); }
    else if (f.restrict) extra = E('restrict', {}, salt);
    else if (f.t === 'P' && !f.cap && !f.promo && racing(P, i)) extra = E('race', {}, salt);
    else if (f.attacks.length) { extra = E('attack', { T: onT(f.attacks) }, salt); f.attacks.forEach(function (q) { hl.push(q); arrows.push([f.to, q]); }); }
    if (extra) parts.push(extra);
    if (extra && f.check && /^sac/.test(used || '')) parts.push(w.say('alsoCheck', {}, salt));
    return { f: f, text: parts.join(' '), arrows: arrows, hl: hl, used: used };
  }

  function racing(P, k) {
    for (var j = k + 2; j < P.mv.length; j += 2) if (P.mv[j] && P.mv[j].m && P.mv[j].m.promo) return true;
    return false;
  }

  function opponentStep(P, i, L, w, remainingSolver) {
    var C = eng(), s = P.states[i], info = P.mv[i], m = info.m, b = s.board, me = s.turn;
    var lg = info.legal, inChk = C.inCheck(s), p = info.piece, t = p[1];
    var s2 = P.states[i + 1];
    var blocks = inChk && t !== 'K' && !info.cap;
    var act = actPhrase(L, w, { board: b, blocks: blocks }, info, i);
    var O = L.side(me);
    var key = lg.length === 1 ? 'opOnly' : inChk ? 'opCheck' : 'opBest';
    var parts = [w.say(key, { O: O, A: act }, i)];
    var tail = null;
    var nextMate = P.mv[i + 1] && P.mv[i + 1].m && C.status(P.states[i + 2]) === 'checkmate';
    var prevSac = i > 0 && P.mv[i - 1] && solverSacTaken(P, i - 1, m);
    if (prevSac) tail = w.say('tailBait', {}, i);
    else if (nextMate && lg.length > 1) {
      var others = lg.filter(function (o) { return o !== m; });
      var allMate = others.length > 0 && others.every(function (o) { var ns = C.apply(s, o); return C.mateInOneMoves(ns).length > 0; });
      tail = w.say(allMate ? 'tailAll' : 'tailMate', {}, i);
    } else if (nextMate) tail = w.say('tailMate', {}, i);
    if (tail) parts.push(tail);
    return { text: parts.join(' '), arrows: [[m.from, m.to]], hl: [m.to] };
  }
  function solverSacTaken(P, i, reply) {
    try { var f = solverFacts(P, i); return f.sac && reply.to === f.to; } catch (e) { return false; }
  }

  // Mate explanation (escape-square accounting)
  function mateAccount(L, mi) {
    var T = TPL[L.lang], b = mi.board, out = [];
    var ckp = function (c) { return L.on(c.type, c.sq); };
    var nonK = mi.checkers.filter(function (c) { return c.type !== 'K'; });
    if (nonK.length === 0) nonK = mi.checkers;
    if (nonK.length > 1) out.push(fill(T.cTwo, { k: S(mi.ksq), C: ckp(nonK[0]), C2: ckp(nonK[1]) }, L.lang));
    else out.push(fill(T.cOne, { k: S(mi.ksq), C: ckp(nonK[0]) }, L.lang));
    var ck = mi.ck;
    if (nonK.length > 1) out.push(T.dbl);
    else if (ck) {
      var prot = mi.protectors.slice().sort(function (a, c) { return (VAL[a.type] || 20000) - (VAL[c.type] || 20000); });
      var adj = cheb(ck.sq, mi.ksq) === 1;
      if (adj && prot.length) out.push(fill(T.protC, { C: ckp(ck), D: ckp(prot[0]) }, L.lang));
      else if (!adj) out.push(ck.type === 'N' ? T.noBlockN : T.noBlock);
      else if (ck.type !== 'K') out.push(T.noCap);
    }
    // escape squares
    var cov = {}, covOrder = [], own = {}, ownOrder = [], guard = [];
    mi.nb.forEach(function (n) {
      if (n.kind === 'own') { var t = n.occ[1]; if (!own[t]) { own[t] = []; ownOrder.push(t); } own[t].push(n.sq); }
      else if ((n.kind === 'covered' || n.kind === 'guarded') && !(mi.ck && n.sq === mi.ck.sq)) {
        var by = n.by.slice().sort(function (a, c) { var ac = mi.ck && a.sq === mi.ck.sq ? -1 : 0, cc = mi.ck && c.sq === mi.ck.sq ? -1 : 0; return (ac - cc) || ((VAL[c.type] || 0) - (VAL[a.type] || 0)); })[0];
        if (n.kind === 'guarded') guard.push({ sq: n.sq, D: by });
        else { var k = by.sq; if (!cov[k]) { cov[k] = { A: by, sqs: [] }; covOrder.push(k); } cov[k].sqs.push(n.sq); }
      }
    });
    var parts = [], be = function (n) { return n > 1 ? T.be2 : T.be1; };
    covOrder.forEach(function (k) { var c = cov[k]; parts.push(fill(T.escCov, { sq: L.sqs(c.sqs), be: be(c.sqs.length), A: L.on(c.A.type, c.A.sq) }, L.lang)); });
    ownOrder.forEach(function (t) { parts.push(fill(T.escOwn, { sq: L.sqs(own[t]), be: be(own[t].length), grp: L.owns(t, own[t]) }, L.lang)); });
    guard.forEach(function (g) { parts.push(fill(T.escGuard, { sq: S(g.sq), be: T.be1, D: L.on(g.D.type, g.D.sq) }, L.lang)); });
    if (parts.length) out.push(T.escHead + parts.join(L.lang === 'ur' ? '؛ ' : '; ') + (L.lang === 'ur' ? '۔' : '.'));
    return out.map(function (x) { return ENDER.test(x) ? x : x + (L.lang === 'ur' ? '۔' : '.'); });
  }

  function patternList(L, mi) {
    var N = TPL[L.lang].patName, out = [];
    if (mi.pat !== 'generic') out.push(N[mi.pat]);
    mi.tags.forEach(function (t) { out.push(N[t]); });
    if (!out.length) {
      var ck = mi.ck;
      if (ck && ck.type === 'Q' && mi.protectors.length) out.push(N.queenSup);
      else if (ck) out.push(N.generic.replace('{p}', L.lang === 'en' ? NAME.en[ck.type].replace(/^./, function (c) { return c.toUpperCase(); }) : NAME.ur[ck.type]));
    }
    return out;
  }

  var THEME_PAT = { fork: 'fork', pin: 'pin', skewer: 'skewer', discoveredAttack: 'disc', sacrifice: 'sac', deflection: 'defl', attraction: 'decoy', capturingDefender: 'removeDef', promotion: 'promoT' };

  function summaryWin(P, L, w, patSet, f0, seed) {
    var C = eng(), T = TPL[L.lang], s0 = P.states[0], sN = P.states[P.states.length - 1], me = s0.turn, en = opp(me);
    var won = [], lost = [], i, wonVal = 0, lostVal = 0;
    for (i = 0; i < P.mv.length; i++) {
      var inf = P.mv[i]; if (!inf || !inf.cap) continue;
      if (i % 2 === 0) { won.push(inf.cap[1]); wonVal += VAL[inf.cap[1]]; } else { lost.push(inf.cap[1]); lostVal += VAL[inf.cap[1]]; }
      if (inf.m.promo && i % 2 === 0) wonVal += VAL[inf.m.promo.toUpperCase()] - 100;
    }
    var net = (mat(sN.board, me) - mat(sN.board, en)) - (mat(s0.board, me) - mat(s0.board, en));
    var pieceList = function (arr) {
      var cnt = {}, order = [];
      arr.forEach(function (t) { if (!cnt[t]) { cnt[t] = 0; order.push(t); } cnt[t]++; });
      return L.list(order.map(function (t) { return L.lang === 'en' ? (cnt[t] > 1 ? numWord(cnt[t], 'en') + ' ' + PLURAL[t] : 'a ' + NAME.en[t]) : (cnt[t] > 1 ? numWord(cnt[t], 'ur') + ' ' + NAME.ur[t] : NAME.ur[t]); }));
    };
    var what;
    var n = Math.round(net / 100);
    if (net >= 100 && won.length) {
      what = fill(T.gain, { S: L.side(me), won: pieceList(won), lost: lost.length ? fill(T.lostPart, { lost: pieceList(lost) }, L.lang) : '', n: numWord(Math.max(1, n), L.lang) }, L.lang);
    } else if (net >= 300 && P.mv.some(function (x, k) { return k % 2 === 0 && x && x.m && x.m.promo; })) {
      var pm = P.mv.filter(function (x, k) { return k % 2 === 0 && x && x.m && x.m.promo; })[0].m.promo.toUpperCase();
      what = fill(T.gainPromo, { S: L.side(me), N: L.lang === 'en' ? NAME.en[pm] : NAME.ur[pm], n: numWord(Math.max(1, n), L.lang) }, L.lang);
    } else what = fill(T.gainEven, { S: L.side(me) }, L.lang);
    var key = T.keyNone, th = P.themes || [];
    for (i = 0; i < th.length; i++) if (T.keyTheme[th[i]]) { key = T.keyTheme[th[i]]; break; }
    if (key === T.keyNone && patSet.length) {
      var nm = patSet[0]; key = L.lang === 'en' ? 'The key tactic is: ' + nm.toLowerCase() + '.' : 'اصل چال: ' + nm + '۔';
    }
    return w.say('sumWin', { what: what, key: key }, seed);
  }

  function fallbackStep(P, i, L) {
    var u = String(P.raw.moves[i] || ''), a = u.slice(0, 2), b = u.slice(2, 4);
    var ok = /^[a-h][1-8]$/.test(a) && /^[a-h][1-8]$/.test(b);
    var idx = function (n) { return (8 - +n[1]) * 8 + FILES.indexOf(n[0]); };
    var txt = ok ? (L.lang === 'en' ? 'Move from ' + '§' + a + '§' + ' to ' + '§' + b + '§' + '.' : '§' + a + '§' + ' سے ' + '§' + b + '§' + ' پر جائیں۔') : (L.lang === 'en' ? 'Play the next move.' : 'اگلی چال چلیں۔');
    return { moveIdx: i, san: u, text: txt, arrows: ok ? [[idx(a), idx(b)]] : [], highlight: ok ? [idx(b)] : [] };
  }

  // ---------------------------------------------------------------- public
  function explain(puzzle, opts) {
    var lang = opts && opts.lang === 'ur' ? 'ur' : 'en';
    var L = mkLang(lang), T = TPL[lang];
    var raw = { steps: [], headline: '', summary: '', patterns: [] };
    var P = null;
    try {
      puzzle = puzzle || {};
      var moves = Array.isArray(puzzle.moves) ? puzzle.moves.slice() : [];
      var p0 = { fen: puzzle.fen, moves: moves, themes: puzzle.themes, goal: puzzle.goal === 'win' ? 'win' : 'mate', raw: { moves: moves } };
      P = parseLine(p0); P.themes = puzzle.themes || []; P.raw = p0.raw; P.goal = p0.goal;
      var seed = hash(String(puzzle.fen) + '|' + moves.join(' '));
      var w = Writer(L, seed);
      var solver = P.states[0].turn, nSolver = Math.ceil(moves.length / 2);
      var head = P.goal === 'mate'
        ? w.say('headMate', { S: L.side(solver), n: numWord(nSolver, lang) }, 0)
        : w.say('headWin', { S: L.side(solver) }, 0);
      var steps = [], patSet = [], mi = null, finalMate = false;
      var lastIdx = P.ok ? moves.length - 1 : -1;
      if (P.ok && moves.length && eng().status(P.states[moves.length]) === 'checkmate' && (moves.length - 1) % 2 === 0) { finalMate = true; try { mi = mateInfo(P, moves.length - 1); } catch (e) { mi = null; } }
      var N = T.patName;
      for (var i = 0; i < moves.length; i++) {
        var st;
        try {
          if (!P.mv[i]) throw new Error('bad move');
          var info = P.mv[i];
          if (i % 2 === 0) {
            var isLast = finalMate && i === lastIdx && mi;
            var r = solverStep(P, i, L, w, isLast, mi, null);
            st = { moveIdx: i, san: info.san, text: r.text, arrows: r.arrows, highlight: uniq(r.hl) };
            var f = r.f;
            if (!isLast) {
              var UM = { dcheck: N.dcheck, dscheck: N.dscheck, fork: N.fork, forkK: N.fork, pin: N.pin, pinK: N.pin, skewer: N.skewer, disc: N.disc, sac: N.sac, sacRecap: N.sac, sacDecoy: N.decoy, sacDefl: N.defl, removeDef: N.removeDef };
              if (r.used && UM[r.used]) patSet.push(UM[r.used]);
              if (f.promo) patSet.push(N.promoT);
            }
          } else {
            var ro = opponentStep(P, i, L, w);
            st = { moveIdx: i, san: info.san, text: ro.text, arrows: ro.arrows, highlight: uniq(ro.hl) };
          }
        } catch (e) { if (root.PUZZLE_EXPLAIN_DEBUG) throw e; st = fallbackStep(P, i, L); }
        steps.push(st);
      }
      var summary;
      if (finalMate && mi) {
        var pl = patternList(L, mi); pl.forEach(function (x) { patSet.unshift(x); });
        var ac = mateAccount(L, mi).join(' ');
        var tk = mi.pat !== 'generic' ? mi.pat : (mi.double ? 'dcheck' : mi.disc ? 'dscheck' : 'generic');
        summary = w.say('sumMate', { ac: ac, teach: T.teach[tk] }, 3);
      } else if (P.ok) {
        summary = summaryWin(P, L, w, uniqKeep(patSet), null, 3);
        // themes -> pattern names when the engine saw none
        (P.themes || []).forEach(function (th) { if (THEME_PAT[th] && patSet.indexOf(N[THEME_PAT[th]]) < 0) patSet.push(N[THEME_PAT[th]]); });
        if (!patSet.length) patSet.push(N.win);
        if (P.goal === 'mate' && !finalMate) summary = w.say('sumWin', { what: lang === 'en' ? 'The line keeps the pressure on.' : 'یہ لائن دباؤ برقرار رکھتی ہے۔', key: T.keyNone }, 3);
      } else summary = lang === 'en' ? 'Work through the moves one at a time and look for checks, captures and threats.' : 'چالوں پر ایک ایک کر کے غور کریں اور چیک، کیپچر اور خطرے تلاش کریں۔';
      raw.headline = head; raw.steps = steps; raw.summary = summary; raw.patterns = uniqKeep(patSet);
    } catch (e) {
      if (root.PUZZLE_EXPLAIN_DEBUG) throw e;
      raw.headline = raw.headline || (lang === 'en' ? 'Find the best move.' : 'بہترین چال تلاش کریں۔');
      raw.steps = (puzzle && Array.isArray(puzzle.moves) ? puzzle.moves : []).map(function (u, i) { return fallbackStep({ raw: { moves: puzzle.moves } }, i, L); });
      raw.summary = raw.summary || (lang === 'en' ? 'Look for checks, captures and threats.' : 'چیک، کیپچر اور خطرے تلاش کریں۔');
    }
    // render markers; text vs speech
    var steps2 = raw.steps.map(function (st) { return { moveIdx: st.moveIdx, san: st.san, text: fin(st.text, lang, false), arrows: st.arrows, highlight: st.highlight, _raw: st.text }; });
    var speechParts = [raw.headline].concat(steps2.map(function (s) { return s._raw; }), [raw.summary]).map(function (x) { return fin(x, lang, true); });
    steps2.forEach(function (s) { delete s._raw; });
    return { headline: fin(raw.headline, lang, false), steps: steps2, summary: fin(raw.summary, lang, false), patterns: raw.patterns, speech: speechParts.join(' ') };
  }
  function uniq(a) { var o = []; a.forEach(function (x) { if (o.indexOf(x) < 0) o.push(x); }); return o; }
  function uniqKeep(a) { return uniq(a); }

  var api = { explain: explain, version: 1 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PuzzleExplain = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
