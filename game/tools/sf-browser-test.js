// Real-browser check of the Stockfish integration. Usage: NODE_PATH=$(npm root -g) node tools/sf-browser-test.js http://127.0.0.1:PORT/
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://127.0.0.1:8000/';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  const mate1 = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
  async function open(url, block) {
    const ctx = await browser.newContext(); const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    page.on('response', (r) => { if (r.status() >= 400 && !/precache-manifest\.json/.test(r.url())) errs.push(r.status() + ' ' + r.url()); }); // dev server has no precache-manifest.json (build step makes it)
    if (block) await page.route('**/sf/*.wasm', (r) => r.abort());
    await page.goto(url); return { ctx, page, errs };
  }
  console.log('1. analysis board, Stockfish path');
  let { ctx, page, errs } = await open(base + 'analyze.html?fen=' + encodeURIComponent(mate1));
  await page.waitForSelector('#anaBox .aline', { timeout: 60000 });
  await page.waitForTimeout(500);
  const rows = await page.$$eval('#anaBox .aline', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
  console.log('   lines:', JSON.stringify(rows));
  ok(rows.some((r) => /Ra8#?/.test(r)) && rows.some((r) => /M1/.test(r)), 'mate in 1 (Ra8#, +M1) shown');
  const note = await page.$eval('#anaEngNote', (e) => e.textContent);
  console.log('   indicator:', note); ok(/Stockfish$/.test(note), 'indicator says Stockfish');
  const sel = await page.$eval('#anaEng', (e) => e.value); ok(sel === 'sf', 'toggle on Stockfish');
  const probe = await page.evaluate(async () => {
    const C = window.Chess, S = window.SfEngine, out = {};
    out.start = await S.evaluate(C.newGame(), { depth: 14, time: 4000, multipv: 3 });
    out.mate = await S.evaluate(C.fromFEN('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'), { depth: 14, time: 3000 });
    out.upQ = await S.evaluate(C.fromFEN('4k3/8/8/8/8/8/8/Q3K3 w - - 0 1'), { depth: 14, time: 3000 });
    out.upQb = await S.evaluate(C.fromFEN('4k3/8/8/8/8/8/8/Q3K3 b - - 0 1'), { depth: 14, time: 3000 });
    out.mated = await S.evaluate(C.fromFEN('7k/5K2/8/8/8/8/8/6R1 b - - 0 1'), { depth: 14, time: 3000 });
    return out;
  });
  const sm = (r) => ({ depth: r.depth, score: r.score, mate: r.mate, best: r.move && r.move.from + '>' + r.move.to, n: r.alts.length });
  console.log('   start', JSON.stringify(sm(probe.start)), '\n   mate1', JSON.stringify(sm(probe.mate)), '\n   Q up (w to move)', JSON.stringify(sm(probe.upQ)), '\n   Q up (b to move)', JSON.stringify(sm(probe.upQb)), '\n   getting mated', JSON.stringify(sm(probe.mated)));
  ok(probe.start.depth >= 12 && probe.start.alts.length === 3 && Math.abs(probe.start.score) < 120, 'start position ~equal, 3 multipv lines, depth >= 12');
  ok(probe.mate.mate === 1 && probe.mate.move.from === 56 && probe.mate.move.to === 0 && probe.mate.engine === 'stockfish', 'mate in 1 found: Ra1-a8');
  ok(probe.upQ.score > 500 && probe.upQb.score < -500, 'eval sign follows side to move (side with the queen is positive)');
  ok(probe.mated.mate === -1 && probe.mated.score < -98000, 'getting mated: negative mate score from the mated side');
  // toggle to built-in
  await page.selectOption('#anaEng', 'bi'); await page.waitForTimeout(300);
  await page.waitForSelector('#anaBox .aline', { timeout: 30000 });
  ok(/Built-in/.test(await page.$eval('#anaEngNote', (e) => e.textContent)), 'toggle to Built-in updates the indicator');
  ok(await page.evaluate(() => localStorage.getItem('chessEngine')) === 'builtin', 'preference stored');
  const rows2 = await page.$$eval('#anaBox .aline', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
  ok(rows2.some((r) => /Ra8/.test(r)), 'built-in also finds Ra8: ' + JSON.stringify(rows2[0]));
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await ctx.close();

  console.log('2. wasm blocked -> fallback to built-in');
  ({ ctx, page, errs } = await open(base + 'analyze.html?fen=' + encodeURIComponent(mate1), true));
  await page.waitForSelector('#anaBox .aline', { timeout: 60000 });
  await page.waitForTimeout(800);
  const n2 = await page.$eval('#anaEngNote', (e) => e.textContent); console.log('   indicator:', n2);
  const r2 = await page.$$eval('#anaBox .aline', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
  ok(/Built-in/.test(n2) && /could not load/.test(n2), 'indicator reports fallback');
  ok(r2.some((r) => /Ra8/.test(r)), 'lines still shown via built-in engine');
  await ctx.close();

  console.log('3. batch run (review path) through SfEngine.run');
  ({ ctx, page, errs } = await open(base + 'analyze.html'));
  await page.waitForSelector('#anaBox .aline', { timeout: 60000 });
  const batch = await page.evaluate(async () => {
    const C = window.Chess; let s = C.newGame(); const states = [s];
    for (const u of ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4']) { const m = C.legal(s).find((x) => 'abcdefgh'[x.from & 7] + (8 - (x.from >> 3)) + 'abcdefgh'[x.to & 7] + (8 - (x.to >> 3)) === u); s = C.apply(s, m); states.push(s); }
    const p = window.SfEngine.run({ states, depth: 10, time: 400, multipv: 3, onProgress: () => {} }); const t0 = Date.now(); const r = await p.promise;
    return { n: r.length, ms: Date.now() - t0, engines: [...new Set(r.map((x) => x.engine))], depths: r.map((x) => x.depth), alts: r.map((x) => x.alts.length) };
  });
  console.log('   ', JSON.stringify(batch));
  ok(batch.n === 6 && batch.engines.join() === 'stockfish' && batch.alts.every((a) => a === 3), 'review batch: 6 positions, Stockfish, 3 lines each');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
  await ctx.close(); await browser.close();
  console.log(`browser test: ${pass} ok, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
