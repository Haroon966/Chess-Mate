/* Coach clips: every English line the app can speak has a file recorded from the text it has now, for every coach, and nothing else is shipped.
 * The hashes are in coach/audio/clips.json, written by tts/kokoro_coach.py (publish).   node test_coach_audio.js */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const AUD = path.join(__dirname, 'coach', 'audio');
const J = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8'));
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) pass++; else { fail++; console.log('FAIL ' + m + (d ? ': ' + d : '')); } };
const some = (a) => a.length + ' (' + a.slice(0, 5).join(', ') + ')';
const sha = (x, n) => crypto.createHash('sha1').update(x).digest('hex').slice(0, n);
const file = (c, id) => path.join(AUD, c, 'en', id.replace(/#/g, '_') + '.mp3');

const lines = J('coach/lines.json'), coaches = J('coach/coaches.json').coaches.map((c) => c.id), man = J('coach/audio/manifest.json'), idx = J('coach/audio/clips.json');
// what the app can ask for: say(id) -> "id#variant", spokenMove -> frag.*, lessons -> lesson.<lesson>.<step>.<kind>
const texts = {}, textOnly = [];
const add = (id, o) => { const t = (o.say_en || o.en || '').trim(); if (!t || t.includes('{')) textOnly.push(id); else texts[id] = t; };
for (const [id, e] of Object.entries(lines.lines)) e.variants.forEach((v, i) => add(id + '#' + i, v));
for (const [id, f] of Object.entries(lines.frags)) add(id, f);
for (const f of ['lessons', 'lessons-extra']) for (const l of J(`coach/${f}.json`).lessons) for (const s of l.steps) {
  for (const k of ['intro', 'extra', 'success', 'wrong', 'hint', 'wrong_piece']) if (s[k]) add(`lesson.${l.id}.${s.id}.${k}`, s[k]);
}
const ids = Object.keys(texts);
ok(ids.length > 0, 'there are texts');
ok(textOnly.every((id) => /^review\./.test(id)), 'only review lines with a move filled in are text only', textOnly.join(', '));

for (const c of coaches) {
  const set = new Set((man[c] || {}).en), a = idx.audio[c] || {};
  let m = ids.filter((id) => !set.has(id)); ok(!m.length, c + ': in the manifest', some(m));
  m = [...set].filter((id) => !texts[id]); ok(!m.length, c + ': manifest has no clip that cannot play', some(m));
  m = ids.filter((id) => !fs.existsSync(file(c, id)) || fs.statSync(file(c, id)).size < 1000); ok(!m.length, c + ': file exists', some(m));
  m = ids.filter((id) => idx.texts[id] !== sha(texts[id], 8)); ok(!m.length, c + ': recorded from the current text (run tts/kokoro_coach.py)', some(m));
  m = ids.filter((id) => fs.existsSync(file(c, id)) && a[id] !== sha(fs.readFileSync(file(c, id)), 6)); ok(!m.length, c + ': file is the one in clips.json', some(m));
  const want = new Set(ids.map((id) => path.basename(file(c, id))));
  m = fs.readdirSync(path.join(AUD, c, 'en')).filter((f) => !want.has(f)); ok(!m.length, c + ': no unused files', some(m));
}
ok(new Set(coaches.map((c) => idx.voices[c].split(' ')[0])).size === coaches.length, 'every coach has its own voice', JSON.stringify(idx.voices));

// fragments: every piece, square and joining word that Coach.spokenMove can put together
for (const id of [...['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'].map((p) => 'frag.piece.' + p), 'frag.to', 'frag.takes', 'frag.from', 'frag.castle_short', 'frag.castle_long', 'frag.promote_to', 'frag.check_word', 'frag.mate_word']) ok(texts[id], id + ' exists');
for (const f of 'abcdefgh') for (const r of '12345678') ok(texts['frag.sq.' + f + r], 'frag.sq.' + f + r + ' exists');

// puzzle-tts.js plays some of the lines after a puzzle, with a fixed number of variants
const src = fs.readFileSync(path.join(__dirname, 'puzzle-tts.js'), 'utf8'), clips = [...src.matchAll(/\{ id: '([\w.]+)', n: (\d+) \}/g)];
ok(clips.length > 0, 'found the lines puzzle-tts.js plays');
for (const [, id, n] of clips) for (let i = 0; i < +n; i++) ok(texts[id + '#' + i], `puzzle-tts.js: ${id}#${i} exists`);
// the audio cache is cleared by name and by clips.json, so both files must agree on it
const cache = (f) => (/AUDIO_CACHE = '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, f), 'utf8')) || [])[1];
ok(cache('sw.js') && cache('sw.js') === cache('pwa.js'), 'sw.js and pwa.js use the same audio cache');

console.log(`${ids.length} clips for each of ${coaches.length} coaches, ${textOnly.length} lines are text only`);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
