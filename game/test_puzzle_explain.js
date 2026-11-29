// Tests for puzzle-explain.js and puzzle-tts.js. Run: node test_puzzle_explain.js
const fs = require('fs'), path = require('path');
const PE = require('./puzzle-explain.js');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL:', msg); } };

const allText = (r) => [r.headline].concat(r.steps.map((s) => s.text), [r.summary]).join(' ');
const SYMBOLS = /[#+=]|\b[KQRBN]?[a-h]?x[a-h][1-8]\b|\b[KQRBN][a-h]?[1-8]?[a-h][1-8]\b|O-O/;

function structural(p, tag) {
  const en = PE.explain(p), ur = PE.explain(p, { lang: 'ur' });
  for (const [lang, r] of [['en', en], ['ur', ur]]) {
    const t = tag + ' ' + lang;
    ok(typeof r.headline === 'string' && r.headline.length > 0, t + ' headline');
    ok(typeof r.summary === 'string' && r.summary.length > 0, t + ' summary');
    ok(Array.isArray(r.steps) && r.steps.length === p.moves.length, t + ' one step per move');
    r.steps.forEach((s, i) => {
      ok(s.moveIdx === i, t + ' moveIdx ' + i);
      ok(typeof s.text === 'string' && s.text.trim().length > 0, t + ' step text ' + i);
      ok(typeof s.san === 'string' && s.san.length > 0, t + ' san ' + i);
      ok(Array.isArray(s.arrows) && s.arrows.every((a) => a.length === 2 && a.every((x) => Number.isInteger(x) && x >= 0 && x < 64)), t + ' arrows ' + i);
      ok(Array.isArray(s.highlight) && s.highlight.every((x) => Number.isInteger(x) && x >= 0 && x < 64), t + ' highlight ' + i);
      ok(!/§/.test(s.text), t + ' no leftover marker');
    });
    ok(Array.isArray(r.patterns) && r.patterns.length > 0, t + ' patterns');
    ok(typeof r.speech === 'string' && r.speech.length > 0, t + ' speech');
    ok(!/undefined|NaN|\{|\}/.test(r.speech + allText(r)), t + ' no template leftovers');
  }
  ok(!SYMBOLS.test(en.speech), tag + ' en speech has no symbols/SAN: ' + (en.speech.match(SYMBOLS) || [''])[0]);
  ok(!/[A-Za-z0-9]/.test(ur.speech), tag + ' ur speech has no Latin/digits: ' + (ur.speech.match(/.{0,12}[A-Za-z0-9].{0,6}/) || [''])[0]);
  ok(!/[A-Za-z0-9]/.test(ur.steps.map((s) => s.text).join('') + ur.summary + ur.headline + ur.patterns.join('')), tag + ' ur captions Urdu script only');
  return { en, ur };
}

// ---------------------------------------------------------------- hand-built puzzles
const CASES = [
  { name: 'back-rank mate', fen: '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', moves: ['a1a8'], goal: 'mate', pat: 'Back-rank mate', must: [/back-rank/i, /rook/, /a8/, /g8/, /f7/, /h7/, /pawns?/, /checkmate/i] },
  { name: 'smothered mate', fen: '6rk/6pp/8/6N1/8/8/8/7K w - - 0 1', moves: ['g5f7'], goal: 'mate', pat: 'Smothered mate', must: [/smothered/i, /knight/, /f7/, /h8/, /own (rook|bishop|pawn)/] },
  { name: 'smothered mate with queen sacrifice', fen: '5r1k/6pp/7N/8/8/8/Q7/7K w - - 0 1', moves: ['a2g8', 'f8g8', 'h6f7'], goal: 'mate', pat: 'Smothered mate', must: [/sacrifice|deflect/i, /queen/, /g8/, /smothered/i, /f7/, /forced|only legal/i] },
  { name: 'ladder mate', fen: '4k3/R7/8/8/8/8/8/1R4K1 w - - 0 1', moves: ['b1b8'], goal: 'mate', pat: 'Ladder mate', must: [/ladder/i, /rook/, /b8/, /a7/, /e8/] },
  { name: 'queen and king mate', fen: '7k/8/6K1/8/8/8/1Q6/8 w - - 0 1', moves: ['b2g7'], goal: 'mate', pat: 'Queen and king mate', must: [/queen/, /g7/, /h8/, /protected by the king/, /g8/, /h7/] },
  { name: 'double check mate', fen: 'r1bqkb1r/1pp1pppp/p4n2/1N2n3/Q1Pp4/8/PP1PPPPP/R1B1KB1R w KQkq - 0 1', moves: ['b5c7'], goal: 'mate', pat: 'Double check', must: [/double.check/i, /knight/, /c7/, /queen on a4/, /e8/] },
  { name: 'discovered check mate', fen: '4r1k1/5p1R/2Bb1Pp1/p3r1P1/3N1KP1/1ppPP3/2Pn4/7R b - - 0 1', moves: ['e5e3'], goal: 'mate', pat: 'Discovered check', must: [/discovered/i, /bishop on d6/, /f4/] },
  { name: 'arabian mate', fen: '7k/R7/5N2/8/8/8/8/6K1 w - - 0 1', moves: ['a7h7'], goal: 'mate', pat: 'Arabian mate', must: [/arabian/i, /rook/, /h7/, /knight on f6/] },
  { name: 'anastasia mate', fen: '8/4N1pk/8/8/8/8/K7/R7 w - - 0 1', moves: ['a1h1'], goal: 'mate', pat: "Anastasia's mate", must: [/anastasia/i, /rook/, /h1/, /h7/, /knight/] },
  { name: 'promotion mate', fen: 'k7/2P5/1K6/8/8/8/8/8 w - - 0 1', moves: ['c7c8q'], goal: 'mate', pat: 'Promotion mate', must: [/promotes to a queen/, /c8/, /checkmate/i] },
  { name: 'queen sac back-rank (deflection style)', fen: '6k1/p1q2ppp/2p2n2/2p2b2/3p4/1P1PQ2P/P1P2PP1/4R1K1 w - - 0 1', moves: ['e3e8', 'f6e8', 'e1e8'], goal: 'mate', pat: 'Back-rank mate', must: [/sacrifice/i, /queen/, /e8/, /knight/, /only legal|forced/i, /back-rank/i] },
  { name: 'knight fork (win)', fen: 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', moves: ['d5c7', 'e8d7', 'c7a8'], goal: 'win', themes: ['fork', 'advantage'], pat: 'Fork', must: [/fork/i, /king/, /rook/, /a8/, /c7/, /net gain|won/i] },
  { name: 'pin (win)', fen: '4k3/3n4/8/8/B7/8/8/4K3 w - - 0 1', moves: ['a4b5', 'e8f8', 'b5d7'], goal: 'win', themes: ['pin'], pat: 'Pin', must: [/pinned/i, /knight on d7/, /king/, /b5/] },
  { name: 'skewer (win)', fen: '8/8/2k3r1/1p4pp/2pp4/R4PPP/1P3K2/8 w - - 0 1', moves: ['a3a6', 'c6d5', 'a6g6'], goal: 'win', themes: ['skewer'], pat: 'Skewer', must: [/skewer/i, /rook on g6/, /king on c6/, /a6/] },
  { name: 'pawn promotion race (win)', fen: '1K6/8/8/p5p1/2P3k1/8/8/8 w - - 0 1', moves: ['c4c5', 'g4f3', 'c5c6', 'g5g4', 'c6c7', 'g4g3', 'c7c8q'], goal: 'win', themes: ['promotion', 'advancedPawn'], pat: 'Promotion', must: [/promotes to a queen/, /c8/, /promoted/i] },
  { name: 'discovered attack / capture (win)', fen: '3r4/5pkp/3bp1p1/pBp5/2P5/1P6/P4PPP/3R2K1 b - - 2 1', moves: ['d6h2', 'g1h2', 'd8d1'], goal: 'win', themes: ['discoveredAttack'], pat: 'Decoy', must: [/bishop/, /h2/, /d1/, /net gain/] },
];

for (const c of CASES) {
  const p = { id: c.name, fen: c.fen, moves: c.moves, goal: c.goal, themes: c.themes };
  const { en, ur } = structural(p, c.name);
  const text = allText(en);
  c.must.forEach((re) => ok(re.test(text), `${c.name}: expected ${re} in: ${text}`));
  ok(en.patterns.includes(c.pat), `${c.name}: patterns ${JSON.stringify(en.patterns)} should include ${c.pat}`);
  ok(PE.explain(p).speech === en.speech, c.name + ' deterministic');
  ok(/^[^]{0,3}(White|Black) to move/.test(en.headline), c.name + ' headline names the side');
  // squares in speech are spelled "e 8", never "e8"
  ok(!/\b[a-h][1-8]\b/.test(en.speech), c.name + ' squares spelled out in speech');
  ok(/\b[a-h][1-8]\b/.test(allText(en)), c.name + ' captions use plain squares');
  // Urdu mentions Urdu piece names + coordinates in Urdu script
  ok(/(کنگ|کوئین|رُک|بشپ|نائٹ|پان)/.test(ur.speech), c.name + ' ur piece names');
  ok(/(اے|بی|سی|ڈی|ای|ایف|جی|ایچ) (ون|ٹو|تھری|فور|فائیو|سکس|سیون|ایٹ)/.test(ur.speech), c.name + ' ur squares');
}
// last step of a mating line says checkmate in both languages
{
  const r = PE.explain({ fen: CASES[0].fen, moves: CASES[0].moves, goal: 'mate' });
  ok(/checkmate/i.test(r.steps[0].text), 'mate step says checkmate');
  ok(r.steps[0].san === 'Ra8#', 'san: ' + r.steps[0].san);
  const u = PE.explain({ fen: CASES[0].fen, moves: CASES[0].moves, goal: 'mate' }, { lang: 'ur' });
  ok(/چیک میٹ/.test(u.steps[0].text), 'ur mate step says چیک میٹ');
  ok(u.patterns.some((x) => /بیک رینک/.test(x)), 'ur pattern name');
  ok(r.steps[0].highlight.includes(6) && r.steps[0].highlight.includes(0), 'mate highlights king g8 and rook a8: ' + r.steps[0].highlight);
}
// opponent reply steps: forced / only legal move wording, and arrow = the move
{
  const r = PE.explain({ fen: CASES[2].fen, moves: CASES[2].moves, goal: 'mate' });
  ok(/only legal move|forced/i.test(r.steps[1].text), 'forced reply explained');
  ok(r.steps[1].arrows.length === 1 && r.steps[1].arrows[0][0] === 5 && r.steps[1].arrows[0][1] === 6, 'opponent arrow f8->g8');
}
// tolerant of junk input: never throws, one step per move
{
  const junk = [{}, null, undefined, { fen: 'garbage', moves: ['e2e4'] }, { fen: CASES[0].fen, moves: ['a1a7', 'zz'] }, { fen: CASES[0].fen, moves: ['h1h8'], goal: 'mate' }, { fen: CASES[0].fen, moves: [] }];
  junk.forEach((p, i) => {
    let r = null; try { r = PE.explain(p, { lang: i % 2 ? 'ur' : 'en' }); } catch (e) { console.log(e); }
    ok(!!r && typeof r.speech === 'string' && Array.isArray(r.steps), 'junk input ' + i + ' does not throw');
    if (r && p && Array.isArray(p.moves)) ok(r.steps.length === p.moves.length && r.steps.every((s) => s.text), 'junk input ' + i + ' steps');
  });
}

// ---------------------------------------------------------------- whole dataset
{
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'puzzles-data.json'), 'utf8'));
  const list = data.puzzles;
  ok(list.length >= 50, 'dataset size ' + list.length);
  global.PUZZLE_EXPLAIN_DEBUG = 1; // surface internal errors instead of silently falling back
  let bad = 0, firstBad = '', nMate = 0, patterns = {};
  for (const p of list) {
    for (const lang of ['en', 'ur']) {
      let r;
      try { r = PE.explain(p, { lang }); } catch (e) { bad++; firstBad = firstBad || `${p.id} ${lang} threw ${e && e.stack}`; continue; }
      let good = r.steps.length === p.moves.length && r.steps.every((s) => typeof s.text === 'string' && s.text.trim()) && r.headline && r.summary && r.speech;
      if (lang === 'ur' && /[A-Za-z0-9]/.test(r.speech)) good = false;
      if (lang === 'en' && SYMBOLS.test(r.speech)) good = false;
      if (!good) { bad++; firstBad = firstBad || `${p.id} ${lang} bad output`; }
      if (lang === 'en') { r.patterns.forEach((x) => { patterns[x] = (patterns[x] || 0) + 1; }); if (p.goal === 'mate') nMate++; }
    }
  }
  delete global.PUZZLE_EXPLAIN_DEBUG;
  ok(bad === 0, `dataset: ${bad} bad explanations; first: ${firstBad}`);
  ok(nMate > 0 || !list.some((p) => p.goal === 'mate'), 'dataset has mates');
  console.log('dataset patterns:', JSON.stringify(patterns));
}

// ---------------------------------------------------------------- TTS with a stubbed speechSynthesis
(async () => {
  const store = {};
  global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const spoken = [];
  class Utt { constructor(t) { this.text = t; } }
  const voicesList = [
    { name: 'eSpeak English', lang: 'en-GB', localService: true },
    { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', localService: false },
    { name: 'Google US English', lang: 'en-US', localService: false },
    { name: 'Samantha', lang: 'en-US', localService: true },
    { name: 'Hindi', lang: 'hi-IN', localService: true }
  ];
  let urduVoice = false, listeners = {};
  const synth = {
    speaking: false, pending: false, paused: false, queue: [], cancelled: 0,
    getVoices() { return urduVoice ? voicesList.concat([{ name: 'Urdu Voice', lang: 'ur-PK', localService: true }]) : voicesList; },
    addEventListener(n, f) { listeners[n] = f; },
    speak(u) { spoken.push(u); synth.queue.push(u); synth.pump(); },
    pump() { if (synth.speaking || !synth.queue.length) return; const u = synth.queue.shift(); synth.speaking = true; const tok = ++synth.tok; setTimeout(() => { if (synth.tok !== tok || !synth.speaking) return; u.onstart && u.onstart(); u.onboundary && u.onboundary({ charIndex: 2 }); setTimeout(() => { if (synth.tok !== tok) return; synth.speaking = false; u.onend && u.onend(); synth.pump(); }, 1); }, 1); },
    tok: 0,
    cancel() { synth.cancelled++; synth.tok++; synth.queue = []; synth.speaking = false; },
    pause() { synth.paused = true; }, resume() { synth.paused = false; }
  };
  // 1) unsupported: never throws, resolves immediately
  delete global.speechSynthesis; delete global.SpeechSynthesisUtterance;
  const TTS = require('./puzzle-tts.js');
  ok(TTS.supported() === false, 'tts unsupported when no speechSynthesis');
  let r = await TTS.speak('Hello there.', { lang: 'en', onend: () => {} }); ok(r === false, 'speak resolves false when unsupported');
  ok(TTS.voices('en').length === 0, 'no voices when unsupported');
  TTS.stop(); TTS.pause(); TTS.resume(); // no throw
  ok(true, 'stop/pause/resume safe');
  await TTS.ready();

  // 2) supported stub
  global.speechSynthesis = synth; global.SpeechSynthesisUtterance = Utt;
  ok(TTS.supported() === true, 'tts supported with stub');
  const vs = TTS.voices('en');
  ok(vs.length === 4 && vs[0].name.indexOf('Natural') >= 0, 'natural voice first: ' + JSON.stringify(vs.map((v) => v.name)));
  ok(vs[vs.length - 1].name === 'eSpeak English', 'espeak last');
  ok(TTS.voices('ur').length === 0, 'no ur voices');
  const text = 'Rook to a 8. That is checkmate! The king on g 8 is trapped; f 7 and h 7 are blocked, so it cannot escape.';
  const sents = TTS.sentences(text);
  ok(sents.length === 3 && sents[1] === 'That is checkmate!', 'sentences split: ' + JSON.stringify(sents));
  ok(TTS.sentences('').length === 0 && TTS.sentences('   ').length === 0, 'empty sentences');
  const long = 'word, '.repeat(80) + 'end.';
  ok(TTS.sentences(long).every((s) => s.length < 200) && TTS.sentences(long).length > 1, 'long sentence chunked');
  ok(TTS.sentences('یہ چیک میٹ ہے۔ شاباش!').length === 2, 'urdu sentence split');

  const seenS = [], seenB = []; let ended = null;
  r = await TTS.speak(text, { lang: 'en', onsentence: (i, t) => seenS.push(i), onboundary: (e) => seenB.push(e.type), onend: (v) => { ended = v; } });
  ok(r === true && ended === true, 'speak resolves true at the end');
  ok(spoken.length === 3 && spoken.map((u) => u.text).join(' ') === sents.join(' '), 'queued one utterance per sentence');
  ok(seenS.join() === '0,1,2', 'onsentence order ' + seenS.join());
  ok(seenB.includes('sentence') && seenB.includes('word'), 'onboundary events');
  ok(spoken.every((u) => u.voice && u.voice.name.indexOf('Natural') >= 0 && u.lang === 'en-US'), 'preferred natural voice used');
  ok(synth.cancelled >= 1, 'cancel() before speaking');

  // setVoice / setRate persisted
  TTS.setVoice('Samantha'); TTS.setRate(1.25);
  const saved = JSON.parse(store.chessPuzzleTtsV1);
  ok(saved.voice === 'Samantha' && saved.rate === 1.25 && saved.enabled === true, 'settings persisted in chessPuzzleTtsV1');
  spoken.length = 0; await TTS.speak('Hi there.', { lang: 'en' });
  ok(spoken[0].voice.name === 'Samantha' && spoken[0].rate === 1.25, 'chosen voice and rate applied');
  TTS.setVoice('');

  // stop() resolves the pending promise with false
  spoken.length = 0;
  const pend = TTS.speak('One. Two. Three. Four.', { lang: 'en' });
  TTS.stop();
  ok((await pend) === false, 'stop resolves false');
  // a new speak supersedes an old one
  const p1 = TTS.speak('Alpha. Beta.', { lang: 'en' }); const p2 = TTS.speak('Gamma.', { lang: 'en' });
  ok((await p1) === false && (await p2) === true, 'newer speak supersedes older');
  // pause/resume
  const p3 = TTS.speak('Delta. Epsilon.', { lang: 'en' }); TTS.pause(); ok(synth.paused && TTS.paused(), 'pause'); TTS.resume(); ok(!synth.paused && !TTS.paused(), 'resume'); await p3;

  // Urdu without a voice: silent, immediate
  spoken.length = 0;
  r = await TTS.speak('یہ چیک میٹ ہے۔', { lang: 'ur' }); ok(r === false && spoken.length === 0, 'ur without voice: nothing spoken');
  urduVoice = true; listeners.voiceschanged && listeners.voiceschanged();
  ok(TTS.voices('ur').length === 1, 'ur voice appears after voiceschanged');
  r = await TTS.speak('یہ چیک میٹ ہے۔', { lang: 'ur' }); ok(r === true && spoken.length === 1 && spoken[0].voice.name === 'Urdu Voice' && spoken[0].lang === 'ur-PK', 'ur voice used');

  // enabled flag persisted; disabled => silent unless force
  TTS.setEnabled(false); ok(TTS.enabled() === false && JSON.parse(store.chessPuzzleTtsV1).enabled === false, 'setEnabled(false) persisted');
  spoken.length = 0; r = await TTS.speak('Hello.', { lang: 'en' }); ok(r === false && spoken.length === 0, 'disabled => silent');
  r = await TTS.speak('Hello.', { lang: 'en', force: true }); ok(r === true && spoken.length === 1, 'force overrides disabled');
  TTS.setEnabled(true);

  // storage blocked: no throw
  const realLS = global.localStorage;
  global.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  let threw = false; try { TTS.setRate(1); TTS.setEnabled(true); await TTS.speak('Hi.', { lang: 'en' }); } catch (e) { threw = true; }
  ok(!threw, 'blocked localStorage does not throw');
  global.localStorage = realLS;

  // cheer: coach clip, then fallbacks
  const played = [];
  global.Audio = class { constructor(u) { this.url = u; this.volume = 1; played.push(u); } play() { setTimeout(() => this.onended && this.onended(), 1); return Promise.resolve(); } pause() {} };
  store.chessCoach = JSON.stringify({ coach: 'sana', voice: 'en', volume: 0.5 });
  r = await TTS.cheer('solved'); ok(r === true && /^coach\/audio\/sana\/en\/move\.best_[0-4]\.mp3$/.test(played[0]), 'cheer solved plays coach clip: ' + played[0]);
  r = await TTS.cheer('miss'); ok(r === true && /^coach\/audio\/sana\/en\/encourage\.after_mistake_[0-2]\.mp3$/.test(played[1]), 'cheer miss plays coach clip: ' + played[1]);
  global.Audio = class { constructor(u) { this.url = u; } play() { setTimeout(() => this.onerror && this.onerror(), 1); return Promise.resolve(); } pause() {} };
  spoken.length = 0; r = await TTS.cheer('solved', { lang: 'en' }); ok(r === true && spoken.length === 1, 'cheer falls back to speechSynthesis when clip fails');
  store.chessCoach = JSON.stringify({ coach: 'sana', muted: true });
  spoken.length = 0; r = await TTS.cheer('solved'); ok(r === false && spoken.length === 0, 'cheer respects muted coach');
  delete store.chessCoach; delete global.Audio;
  spoken.length = 0; r = await TTS.cheer('miss'); ok(r === true && spoken.length >= 1, 'cheer without coach uses speechSynthesis');

  console.log(`puzzle explain/tts: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
