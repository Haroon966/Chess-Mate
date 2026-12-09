#!/usr/bin/env node
/* Compact lesson authoring -> coach/lessons-extra.json
 *   node scripts/build-lessons.js           write coach/lessons-extra.json
 *   node scripts/build-lessons.js --check   exit 1 if the JSON is missing or stale
 *
 * Source: coach/lessons-src.js (units + lessons). An author writes ONE bilingual line per step as [en, ur] and the builder
 * derives everything else, so adding a lesson is a few lines instead of a few hundred:
 *   - say_ur (the Urdu TTS text) from `ur` by transliterating chess terms / squares / SAN into Urdu script (fails on unknown words)
 *   - FEN from `pos: 'e2e4 e7e5'` (moves played from the start position) or an explicit `fen`
 *   - expect/reply from UCI strings ('e2e4', 'e7e8q'), highlight/tap from 'a1 b2 c3'
 *   - success / wrong / hint defaults (hint names the piece to move), overridable per step
 * Every position is checked against engine.js here (legal expect, real mate for mate1, ...); validate_lessons.js re-checks the output.
 * Lesson audio: not generated here. Captions work without it; run tts/gen_coach_audio.py --lessons coach/lessons-extra.json to add voices.
 */
'use strict';
const fs = require('fs'), path = require('path');
const Chess = require('../engine.js');
const ROOT = path.resolve(__dirname, '..');
const SRC = require('../coach/lessons-src.js');
const OUT = path.join(ROOT, 'coach', 'lessons-extra.json');

// ---------------------------------------------------------------- Urdu transliteration (Latin chess terms -> Urdu script)
const WORDS = {
  king: 'کنگ', queen: 'کوئین', rook: 'رُک', rooks: 'رُکس', bishop: 'بشپ', bishops: 'بشپس', knight: 'نائٹ', knights: 'نائٹس', pawn: 'پان', pawns: 'پانز',
  check: 'چیک', checks: 'چیکس', checkmate: 'چیک میٹ', mate: 'میٹ', stalemate: 'اسٹیل میٹ', castling: 'کاسلنگ', castle: 'کاسل', 'en': 'ان', passant: 'پاسنٹ',
  promotion: 'پروموشن', fork: 'فورک', forks: 'فورکس', pin: 'پن', pins: 'پنز', pinned: 'پنڈ', skewer: 'اسکیور', draw: 'ڈرا', opening: 'اوپننگ', openings: 'اوپننگز',
  endgame: 'اینڈ گیم', center: 'سینٹر', develop: 'ڈیولپ', developing: 'ڈیولپنگ', capture: 'کیپچر', captures: 'کیپچرز', square: 'اسکوائر', squares: 'اسکوائرز',
  file: 'فائل', files: 'فائلز', rank: 'رینک', move: 'موو', moves: 'موو', hint: 'ہنٹ', takeback: 'ٹیک بیک', undo: 'اَن ڈو', resign: 'ریزائن',
  'back-rank': 'بیک رینک', ladder: 'لیڈر', opposition: 'اپوزیشن', tempo: 'ٹیمپو', discovered: 'ڈسکورڈ', attack: 'اٹیک', defend: 'ڈیفنڈ', defender: 'ڈیفنڈر',
  trade: 'ٹریڈ', trades: 'ٹریڈز', passed: 'پاسڈ', open: 'اوپن', outpost: 'آؤٹ پوسٹ', italian: 'اطالوی', london: 'لندن', system: 'سسٹم', sicilian: 'سسلین',
  scholar: 'اسکولر', scholars: 'اسکولرز', hanging: 'ہینگنگ', piece: 'پیس', pieces: 'پیسز', doubled: 'ڈبلڈ', isolated: 'آئسولیٹڈ', structure: 'اسٹرکچر',
  smothered: 'اسموتھرڈ', double: 'ڈبل', diagonal: 'ڈائیگنل', gambit: 'گیمبٹ', caro: 'کارو', kann: 'کان', defence: 'ڈیفنس', defense: 'ڈیفنس',
  lucena: 'لوسینا', philidor: 'فلیڈور', position: 'پوزیشن', box: 'باکس', cut: 'کٹ', off: 'آف', trap: 'ٹریپ', traps: 'ٹریپس', plan: 'پلان', safe: 'سیف',
  free: 'فری', protected: 'پروٹیکٹڈ', unprotected: 'اَن پروٹیکٹڈ', protect: 'پروٹیکٹ', exchange: 'ایکسچینج', material: 'میٹیریل', ahead: 'اہیڈ',
  win: 'ون', won: 'ون', lose: 'لوز', game: 'گیم', puzzle: 'پزل', puzzles: 'پزلز', practice: 'پریکٹس', level: 'لیول', start: 'اسٹارٹ', xp: 'ایکس پی',
  line: 'لائن', long: 'لانگ', short: 'شارٹ', light: 'لائٹ', dark: 'ڈارک', color: 'کلر', white: 'وائٹ', black: 'بلیک', wall: 'وال', corner: 'کارنر',
  edge: 'ایج', attacks: 'اٹیکس', back: 'بیک', chain: 'چین', development: 'ڈیولپمنٹ', endgames: 'اینڈ گیمز', kings: 'کنگز', queens: 'کوئینز', rule: 'رول', safety: 'سیفٹی', setup: 'سیٹ اپ', shield: 'شیلڈ', strategy: 'اسٹریٹیجی', tactics: 'ٹیکٹکس', openings: 'اوپننگز', run: 'رن', race: 'ریس', promote: 'پروموٹ', stop: 'اسٹاپ', block: 'بلاک', guard: 'گارڈ', cover: 'کور', reach: 'ریچ', rim: 'رم',
};
const FILE_UR = { a: 'اے', b: 'بی', c: 'سی', d: 'ڈی', e: 'ای', f: 'ایف', g: 'جی', h: 'ایچ' };
const NUM_UR = { 1: 'ون', 2: 'ٹو', 3: 'تھری', 4: 'فور', 5: 'فائیو', 6: 'سکس', 7: 'سیون', 8: 'ایٹ' };
const PIECE_LETTER = { K: 'کنگ', Q: 'کوئین', R: 'رُک', B: 'بشپ', N: 'نائٹ' };
const DIGIT_WORDS = { 0: 'صفر', 1: 'ایک', 2: 'دو', 3: 'تین', 4: 'چار', 5: 'پانچ', 6: 'چھ', 7: 'سات', 8: 'آٹھ', 9: 'نو' };

const UNKNOWN = new Set();
function sayUr(ur, where) {
  let s = ur;
  s = s.replace(/\bO-O-O\b/g, 'لانگ کاسلنگ').replace(/\bO-O\b/g, 'شارٹ کاسلنگ');
  s = s.replace(/\b([KQRBN])([a-h])x?([1-8])[+#]?/g, (_, p, f, n) => `${PIECE_LETTER[p]} ${FILE_UR[f]} ${NUM_UR[n]}`); // Nf3
  s = s.replace(/\b([a-h])x([a-h])([1-8])\b/g, (_, f1, f2, n) => `${FILE_UR[f1]} ${FILE_UR[f2]} ${NUM_UR[n]}`);
  s = s.replace(/\b([a-h])([1-8])\b/g, (_, f, n) => `${FILE_UR[f]} ${NUM_UR[n]}`);   // e4
  s = s.replace(/\[([a-h])\]/g, (_, f) => FILE_UR[f]);                               // [e] = the e-file letter
  s = s.replace(/\d/g, (d) => DIGIT_WORDS[d]);
  const one = (k) => {
    k = k.toLowerCase().replace(/'s$/, '');
    if (WORDS[k]) return WORDS[k];
    if (/^[a-h]$/.test(k)) return FILE_UR[k];                 // a lone file letter: "c Pawn" / "the e-file"
    UNKNOWN.add(k); return k;
  };
  s = s.replace(/[A-Za-z][A-Za-z'-]*/g, (w) => (WORDS[w.toLowerCase()] ? WORDS[w.toLowerCase()] : w.split('-').map(one).join(' ')));
  return s.replace(/\s+/g, ' ').replace(/[+#]/g, '').trim();
}
const T = (pair, where) => {
  if (!Array.isArray(pair) || pair.length !== 2) throw new Error(`${where}: text must be [en, ur]`);
  return { en: pair[0], ur: pair[1], say_ur: sayUr(pair[1], where) };
};

// ---------------------------------------------------------------- positions
const sq = (n) => (8 - +n[1]) * 8 + (n.charCodeAt(0) - 97);
const names = (list) => (list ? String(list).trim().split(/\s+/).filter(Boolean) : []);
const uci = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), ...(u[4] ? { promo: u[4].toUpperCase() } : {}) });
const findMove = (state, u) => Chess.legal(state).find((m) => m.from === sq(u.slice(0, 2)) && m.to === sq(u.slice(2, 4)) && (m.promo || null) === (u[4] ? u[4].toUpperCase() : null));
function posToState(pos, where) {
  let s = Chess.newGame();
  for (const u of names(pos)) { const m = findMove(s, u); if (!m) throw new Error(`${where}: illegal move ${u} in pos`); s = Chess.apply(s, m); }
  return s;
}
const PIECE_EN = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight', P: 'Pawn' };
const praise = [['Yes! Well done.', 'جی ہاں! بہت خوب۔'], ['Correct! Nice work.', 'بالکل درست! اچھا کام۔'], ['That is it! Great move.', 'یہی ہے! شاندار Move۔']];
const defaults = {
  wrong: ['Not quite. Look again.', 'ٹھیک نہیں۔ ایک بار پھر دیکھیں۔'],
  wrongTap: ['That is not one of the squares. Look again.', 'یہ صحیح Square نہیں۔ دوبارہ دیکھیں۔'],
  hintMate: ['Look for a move that gives Check and leaves the King no escape.', 'ایسی Move ڈھونڈیں جو Check دے اور King کے لیے کوئی راستہ نہ چھوڑے۔'],
  hintTap: ['Look at the highlighted area of the board.', 'بورڈ کے نمایاں حصے کو غور سے دیکھیں۔'],
};

const errors = [];
function buildStep(L, S, i, last) {
  const w = `${L.id}.s${i + 1}`;
  const type = S.t === 'recap' ? 'show' : S.t;
  const id = S.t === 'recap' ? 'recap' : 's' + (i + 1);
  let state;
  if (S.fen) state = Chess.fromFEN(S.fen); else state = posToState(S.pos, w);
  const fen = S.fen || Chess.toFEN(state, 1);
  const o = { id, type, fen, orientation: S.o || state.turn };
  const hl = names(S.hl); if (hl.length) o.highlight = hl;
  o.intro = T(S.say, w + '.intro');
  if (S.extra) o.extra = T(S.extra, w + '.extra');
  if (type === 'show') { if (S.success) o.success = T(S.success, w + '.success'); return o; }
  const rot = praise[(i + L.id.length) % praise.length];
  o.success = T(S.success || rot, w + '.success');
  if (type === 'tap') {
    o.tap = names(S.tap);
    o.wrong = T(S.wrong || defaults.wrongTap, w + '.wrong');
    o.hint = T(S.hint || defaults.hintTap, w + '.hint');
  } else if (type === 'mate1') {
    if (S.expect) o.expect = names(S.expect).map(uci);
    o.wrong = T(S.wrong || defaults.wrong, w + '.wrong');
    o.hint = T(S.hint || defaults.hintMate, w + '.hint');
  } else if (type === 'move') {
    const ex = names(S.expect); o.expect = ex.map(uci);
    if (S.accept) o.accept = S.accept;
    o.wrong = T(S.wrong || defaults.wrong, w + '.wrong');
    let hint = S.hint;
    if (!hint && ex[0]) {
      const p = state.board[sq(ex[0].slice(0, 2))], pn = p ? PIECE_EN[p[1]] : 'piece';
      hint = [`Look at your ${pn} on ${ex[0].slice(0, 2)}.`, `${ex[0].slice(0, 2)} پر موجود ${pn} کو دیکھیں۔`];
    }
    o.hint = T(hint, w + '.hint');
    if (S.reply) o.reply = { from: S.reply.slice(0, 2), to: S.reply.slice(2, 4) };
  } else throw new Error(`${w}: unknown step type ${S.t}`);
  return o;
}

function build() {
  const out = { version: 1, units: [], lessons: [] };
  for (const u of SRC.units) out.units.push({ id: u.id, title: { en: u.title[0], ur: u.title[1], say_ur: sayUr(u.title[1], 'unit ' + u.id) }, color: u.color, lessons: u.lessons });
  for (const L of SRC.lessons) {
    try {
      const lesson = { id: L.id, unit: L.unit, title: T(L.title, L.id + '.title'), summary: T(L.summary, L.id + '.summary') };
      if (L.hidden) lesson.hidden = true;
      if (L.placement) lesson.placement = true;
      if (L.icon) lesson.icon = L.icon;
      if (L.theme) lesson.theme = L.theme;   // puzzle theme(s) that map to this lesson (Review / Puzzles deep links)
      lesson.steps = L.steps.map((S, i) => { const st = buildStep(L, S, i, i === L.steps.length - 1); if (S.level) st.level = S.level; return st; });
      if (L.unlock) lesson.unlock_note = T(L.unlock, L.id + '.unlock');
      out.lessons.push(lesson);
    } catch (e) { errors.push(e.message); }
  }
  return out;
}

const data = build();
if (UNKNOWN.size) { console.error('No Urdu transliteration for: ' + [...UNKNOWN].sort().join(', ') + '\n(add them to WORDS in scripts/build-lessons.js)'); process.exit(1); }
if (errors.length) { console.error('build-lessons FAILED:\n - ' + errors.join('\n - ')); process.exit(1); }
const text = JSON.stringify(data, null, 1) + '\n';
if (process.argv.includes('--check')) {
  let cur = ''; try { cur = fs.readFileSync(OUT, 'utf8'); } catch (e) { /* missing */ }
  if (cur !== text) { console.error('coach/lessons-extra.json is missing or stale. Run: node scripts/build-lessons.js'); process.exit(1); }
  console.log('lessons-extra.json is up to date'); process.exit(0);
}
fs.writeFileSync(OUT, text);
console.log(`wrote ${path.relative(ROOT, OUT)}: ${data.lessons.length} lessons, ${data.lessons.reduce((a, l) => a + l.steps.length, 0)} steps, ${data.units.length} units`);
