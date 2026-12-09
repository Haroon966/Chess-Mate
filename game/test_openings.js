// node game/test_openings.js : pure tests for openings-core.js + openings-data.js (every line legal, explanations complete,
// no ambiguous branches, practice-step logic, spaced repetition, custom line save/load)
'use strict';
const assert = require('assert');
const Chess = require('./engine.js'), PGN = require('./pgn.js');
const OC = require('./openings-core.js'), OD = require('./openings-data.js'), EX = require('./explorer-core.js');
let n = 0; const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL ' + name); throw e; } };
const DAY = 86400000, NOW = new Date(2026, 11, 9, 15, 0, 0).getTime();

const C = OC.compile(OD.COURSES, Chess, PGN);

t('every built-in line replays legally and has an explanation for each of your moves', () => {
  assert.deepStrictEqual(C.errors, []);
  assert.strictEqual(C.courses.length, OD.COURSES.length);
  C.courses.forEach((c, i) => assert.strictEqual(c.lines.length, OD.COURSES[i].lines.length, c.id));
});
t('course shape: ~12 courses, 2-4 lines each, 6-12 moves deep, groups and colours', () => {
  assert(C.courses.length >= 11 && C.courses.length <= 14);
  const ids = new Set();
  C.courses.forEach((c) => {
    assert(!ids.has(c.id), 'dup course ' + c.id); ids.add(c.id);
    assert(['w', 'b'].includes(c.color)); assert(OD.GROUPS.some((g) => g[0] === c.group), c.id);
    assert.strictEqual(c.group === 'white', c.color === 'w', c.id);
    assert(c.lines.length >= 2 && c.lines.length <= 4, c.id);
    const lids = new Set();
    c.lines.forEach((l) => {
      assert(!lids.has(l.id), 'dup line ' + l.id); lids.add(l.id);
      const full = Math.ceil(l.sans.length / 2);
      assert(full >= 6 && full <= 12, `${c.id}/${l.id} is ${full} moves`);
      if (c.group === 'e4') assert.strictEqual(l.sans[0], 'e4'); if (c.group === 'd4') assert.strictEqual(l.sans[0], 'd4');
      l.sans.forEach((s, i) => { if (OC.sideOf(i) === c.color) assert(l.why[i] && l.why[i].length > 15, `${l.key} ply ${i + 1}`); else assert.strictEqual(l.why[i], null); });
    });
  });
});
t('no ambiguous branches: no line is a prefix of another, your move is the same after the same moves', () => {
  C.courses.forEach((c) => assert.deepStrictEqual(OC.conflicts(c.lines), [], c.id));
});
t('lines are named openings in the offline table (sanity check of the theory)', () => {
  const want = { italian: /Italian|Giuoco|Two Knights/, ruy: /Ruy Lopez/, qg: /Queen's Gambit|Slav/, london: /London|Queen's Pawn|Indian|Pawn/, scotch: /Scotch/,
    najdorf: /Sicilian/, french: /French/, caro: /Caro-Kann/, scandi: /Scandinavian/, qgd: /Queen's Gambit|Catalan/, kid: /King's Indian|Indian/, slav: /Slav/ };
  C.courses.forEach((c) => c.lines.forEach((l) => { const o = EX.openingOf(l.sans); assert(o, l.key); if (want[c.id]) assert(want[c.id].test(o.name), `${l.key}: ${o.name}`); }));
});
t('compile reports an illegal line and missing explanations', () => {
  const r = OC.compile([{ id: 'x', color: 'w', group: 'white', lines: [{ id: 'bad', name: 'Bad', moves: 'e4 e5 Ke3', why: ['a', 'b'] }, { id: 'ok', name: 'Ok', moves: 'e4 e5 Nf3', why: ['Push the pawn to the centre now.'] }] }], Chess, PGN);
  assert.strictEqual(r.courses[0].lines.length, 1);
  assert(r.errors.some((e) => /illegal move 3/.test(e)));
  assert(r.errors.some((e) => /no explanation for Nf3/.test(e)));
});
t('replay gives canonical SAN with check signs; parse failures stop', () => {
  const r = OC.replay('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7', Chess, PGN);
  assert(r.ok); assert.strictEqual(r.sans[6], 'Qxf7#');
  assert.strictEqual(OC.replay('e4 e4', Chess, PGN).badAt, 1);
  assert.strictEqual(OC.replay('', Chess, PGN).ok, false);
});

// ---------- practice ----------
const italian = C.courses.find((c) => c.id === 'italian'), najdorf = C.courses.find((c) => c.id === 'najdorf');
t('practice a single line as White: right moves, opponent replies, end + summary', () => {
  const l = italian.lines[0], run = OC.start([l]);
  assert(OC.isYourTurn(run)); assert.deepStrictEqual(OC.expected(run), ['e4']);
  assert.strictEqual(OC.reply(run), null); // not the opponent's turn
  assert(OC.play(run, 'e4').ok);
  assert(!OC.isYourTurn(run)); assert.strictEqual(OC.reply(run, () => 0.5), 'e5');
  while (!OC.done(run)) { if (OC.isYourTurn(run)) assert(OC.play(run, OC.expected(run)[0]).ok); else OC.reply(run); }
  const s = OC.summary(run);
  assert.strictEqual(s.line, l); assert.strictEqual(s.missed, 0); assert(s.perfect); assert.strictEqual(s.correct, s.total); assert.strictEqual(s.total, 9);
  assert(OC.play(run, 'a3').ignored);
});
t('wrong move: one miss per move, revealed after 2 tries, then playing it continues', () => {
  const run = OC.start([italian.lines[0]]);
  let r = OC.play(run, 'd4');
  assert(!r.ok && r.miss && !r.reveal); assert.deepStrictEqual(r.expect, ['e4']);
  r = OC.play(run, 'c4'); assert(!r.ok && !r.miss && r.reveal);
  r = OC.play(run, 'Nf3'); assert(!r.ok && !r.miss);
  assert(OC.play(run, 'e4').ok);
  assert.strictEqual(run.misses, 1); assert.strictEqual(run.correct, 0); assert.deepStrictEqual(run.missed, [0]);
  assert.strictEqual(run.tries, 0); assert(!run.revealed);
  OC.reply(run);
  assert(OC.play(run, 'Nf3').ok); assert.strictEqual(run.correct, 1);
  assert.deepStrictEqual(OC.reveal(run), []); // opponent's turn
  OC.reply(run); assert.deepStrictEqual(OC.reveal(run), ['Bc4']); assert.strictEqual(run.misses, 2);
  OC.reveal(run); assert.strictEqual(run.misses, 2); // once per move
});
t('SAN comparison ignores check signs and 0-0', () => {
  assert(OC.sameSan('Bb5+', 'Bb5')); assert(OC.sameSan('0-0', 'O-O')); assert(!OC.sameSan('', ''));
});
t('a course branches: the opponent picks among matching lines, the run narrows to one line', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    let x = seed * 7919; const r = () => { x = (x * 16807) % 2147483647; return x / 2147483647; };
    const run = OC.start(najdorf.lines);
    while (!OC.done(run)) { if (OC.isYourTurn(run)) assert(OC.play(run, OC.expected(run)[0]).ok, run.sans.join(' ')); else OC.reply(run, r); }
    assert.strictEqual(run.cands.length, 1); assert(OC.summary(run).perfect);
    seen.add(OC.line(run).id);
    assert.deepStrictEqual(run.sans, OC.line(run).sans);
  }
  assert.strictEqual(seen.size, 4, [...seen].join());
});
t('start keeps one colour and ignores empty lines', () => {
  assert.strictEqual(OC.start([]), null);
  const run = OC.start([najdorf.lines[0], italian.lines[0], { sans: [] }]);
  assert.strictEqual(run.lines.length, 1); assert.strictEqual(run.color, 'b');
  assert(!OC.isYourTurn(run)); assert.strictEqual(OC.reply(run), 'e4');
});

// ---------- spaced repetition ----------
t('perfect runs grow the interval 1, 3, 7, 14, 30 days; a miss sends it back to 1 day', () => {
  let rec;
  const days = [];
  for (let i = 0; i < 7; i++) { rec = OC.grade(rec, true, NOW); days.push(rec.days); assert.strictEqual(rec.due, OC.addDays(NOW, rec.days)); }
  assert.deepStrictEqual(days, [1, 3, 7, 14, 30, 30, 30]);
  assert.strictEqual(rec.step, 7); assert.strictEqual(rec.seen, 7); assert.strictEqual(rec.perfect, 7); assert(OC.learned(rec));
  rec = OC.grade(rec, false, NOW);
  assert.strictEqual(rec.step, 0); assert.strictEqual(rec.days, 1); assert.strictEqual(rec.due, OC.addDays(NOW, 1)); assert(!OC.learned(rec));
  assert.strictEqual(rec.seen, 8); assert.strictEqual(rec.perfect, 7);
  rec = OC.grade(rec, true, NOW); assert.strictEqual(rec.days, 1); rec = OC.grade(rec, true, NOW); assert.strictEqual(rec.days, 3);
  const r0 = OC.grade(undefined, false, NOW); assert.strictEqual(r0.days, 1); assert.strictEqual(r0.step, 0);
});
t('due / counts / dueLines / prune', () => {
  const L = italian.lines, srs = {};
  assert(!OC.isDue(undefined, NOW)); // new lines are not "due"
  srs[L[0].key] = OC.grade(undefined, true, NOW - 3 * DAY);   // due 2 days ago
  srs[L[1].key] = OC.grade(undefined, false, NOW - 2 * DAY);  // due 1 day ago
  srs[L[2].key] = OC.grade(undefined, true, NOW);             // due tomorrow
  srs['o:gone:x'] = OC.grade(undefined, true, NOW);
  const c = OC.counts(L, srs, NOW);
  assert.deepStrictEqual(c, { due: 2, learned: 2, seen: 3, total: 3 });
  assert.deepStrictEqual(OC.dueLines(L, srs, NOW).map((l) => l.id), [L[0].id, L[1].id]);
  assert.deepStrictEqual(Object.keys(OC.prune(srs, L)).sort(), L.map((l) => l.key).sort());
  assert.deepStrictEqual(OC.counts(L, srs, NOW + 2 * DAY).due, 3);
});

// ---------- custom lines ----------
t('custom lines: make, validate, round-trip through JSON, practise', () => {
  const r = OC.makeCustom({ name: '  My <Vienna>  ', color: 'w', sans: ['e4', 'e5', 'Nc3', 'Nf6', 'f4'], note: 'Gambit!\nSharp' }, Chess, PGN, NOW, () => 0.5);
  assert(r.line); const c = r.line;
  assert.strictEqual(c.name, 'My <Vienna>'); assert.strictEqual(c.note, 'Gambit! Sharp'); assert.strictEqual(c.color, 'w'); assert.strictEqual(c.t, NOW);
  assert.deepStrictEqual(c.sans, ['e4', 'e5', 'Nc3', 'Nf6', 'f4']);
  const back = OC.sanitizeCustom(JSON.parse(JSON.stringify([c, c, { id: 'x', sans: ['e5'] }, null, 'junk', { id: 'y', color: 'b', sans: ['e4'] }])), Chess, PGN);
  assert.deepStrictEqual(back, [c]);
  const L = OC.customLine(c); assert.strictEqual(L.key, 'c:' + c.id); assert(L.custom);
  const run = OC.start([L]);
  while (!OC.done(run)) { if (OC.isYourTurn(run)) assert(OC.play(run, OC.expected(run)[0]).ok); else OC.reply(run); }
  assert.strictEqual(OC.summary(run).total, 3);
  assert(EX.openingOf(c.sans).name.startsWith('Vienna'));
});
t('custom lines: errors and defaults', () => {
  assert(OC.makeCustom({ color: 'w', sans: [] }, Chess, PGN).error);
  assert(OC.makeCustom({ color: 'b', sans: ['e4'] }, Chess, PGN).error); // no black move
  assert(OC.makeCustom({ color: 'w', sans: ['e4', 'e4'] }, Chess, PGN).error);
  const r = OC.makeCustom({ color: 'x', sans: ['d4'], name: '' }, Chess, PGN, NOW);
  assert.strictEqual(r.line.color, 'w'); assert.strictEqual(r.line.name, 'My line');
  assert.strictEqual(OC.makeCustom({ color: 'w', sans: ['d4'], name: 'x'.repeat(200) }, Chess, PGN).line.name.length, 60);
  assert.strictEqual(OC.makeCustom({ id: 'keep', color: 'w', sans: ['d4'] }, Chess, PGN).line.id, 'keep');
  assert(OC.SRS_KEY.startsWith('chess') && OC.CUSTOM_KEY.startsWith('chess'));
});
console.log(`test_openings: ${n} tests passed`);
