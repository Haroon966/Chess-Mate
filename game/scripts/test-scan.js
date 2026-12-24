#!/usr/bin/env node
/* Touch test of "Scan a board" (Playwright global module + system Chrome), at 360x640, 390x844 and 844x390.
 *   node game/scripts/test-scan.js [--shots <dir>] [--only 390x844]
 * Needs neither the model nor a photo: the model file and scan-worker.js are replaced by stand-ins that answer with a known position,
 * so it checks the flow, the corrections and every message, not how well boards are read. Exit code 1 when a check fails. */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright')); }
const GAME = path.resolve(__dirname, '..'), S = require('../setup-core.js'), C = require('../scan-core.js'), crypto = require('crypto');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : ''; };
const SHOTS = arg('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const VPS = [[360, 640], [390, 844], [844, 390]].filter((v) => !arg('--only') || arg('--only').split(',').includes(v.join('x')));
let pass = 0, fail = 0; const log = (n, ok, d) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? '  ' + d : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find((p) => fs.existsSync(p));

// stand-ins: a 300 kB "model", and a worker that answers with `answer`
const MODEL = crypto.createHash('sha256').update('x').digest().toString('hex').repeat(5000), sha = crypto.createHash('sha256').update(MODEL).digest('hex');
const CORE = fs.readFileSync(path.join(GAME, 'scan-core.js'), 'utf8') + `;(()=>{const f=ScanCore.FILES[2];f.bytes=${MODEL.length};f.sha256='${sha}';})();`;
const LOGITS = (fen, close) => { const b = S.parseFen(fen).pos.board, o = []; b.forEach((p, i) => { for (let c = 0; c < 13; c++) o.push(c === (p ? C.CLASSES.indexOf(p[0] === 'w' ? p[1] : p[1].toLowerCase()) : 0) ? 12 : (close || {})[S.squareName(i)] === C.CLASSES[c] ? 11.5 : 0); }); return o; };
const READ = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5B2/PPPP1P1P/RNBQK2R', TRUE = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1P1P/RNBQK2R'; // the knight on f3 is read as a bishop
const answerOf = (o) => `onmessage=(e)=>{const d=e.data;const A=${JSON.stringify(o)};if(d.type==='load'){A.loadError?postMessage({type:'error',at:'load',kind:A.loadError,text:'x'}):postMessage({type:'loaded'});return}setTimeout(()=>postMessage({type:'read',logits:new Float32Array(A.logits),direction:A.direction||[1,0],pic:A.pic||{mean:120,sharp:200},ms:1}),A.wait||50)};`;
const GOOD = { logits: LOGITS(READ, { f3: 'N', a7: '.' }) };

(async () => {
  const srv = cp.spawn('python3', ['-I', '-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], { cwd: GAME });
  const port = await new Promise((r) => { const f = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) r(+m[1]); }; srv.stdout.on('data', f); srv.stderr.on('data', f); });
  process.on('exit', () => srv.kill());
  const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--disable-gpu'] });
  async function open(vp, init) {
    const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' });
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage(), t = { ctx, page, errs: [], asked: [], answer: GOOD, model: 'ok' };
    page.on('pageerror', (e) => t.errs.push(e.message)); page.on('request', (r) => { if (/scan/.test(r.url()) && r.method() !== 'HEAD') t.asked.push(r.url().split('/').slice(3).join('/')); });
    await page.route('**/scan-core.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CORE }));
    await page.route('**/scan-worker.js', (r) => (t.answer === 'broken' ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ contentType: 'text/javascript', body: answerOf(t.answer) })));
    await page.route('**/scan/model/*', async (r) => { // HEAD: the app asks whether the file is there before it offers the download
      if (t.model === 'missing' || (t.model === 'gone' && r.request().method() === 'GET')) return r.fulfill({ status: 404, body: 'no' });
      if (r.request().method() === 'HEAD') return t.model === 'down' ? r.abort('connectionrefused') : r.fulfill({ body: '' });
      if (t.model === 'error') return r.fulfill({ status: 503, body: 'no' });
      if (t.model === 'other') return r.fulfill({ body: MODEL.replace('2', '3') });
      if (t.model === 'cut') { await sleep(1200); return r.abort('connectionreset').catch(() => {}); }
      if (t.model === 'slow') { await sleep(4000); return r.fulfill({ body: MODEL }).catch(() => {}); }
      return r.fulfill({ body: MODEL });
    });
    await page.goto(`http://127.0.0.1:${port}/analyze.html`); await page.waitForSelector('#anaHub [data-h="scan"]');
    t.text = () => page.evaluate(() => document.querySelector('#scanUi .scan-card').innerText);
    t.scan = async () => { await page.tap('[data-h="scan"]'); await page.waitForSelector('#scanUi:not([hidden]) .scan-body:not(.scan-busy)'); };
    t.get = async () => { await page.tap('[data-sc="get"]'); await page.waitForSelector('[data-sc="cam"]', { timeout: 20000 }); };
    t.photo = async (o) => { // a drawn board, as a JPEG with EXIF orientation 6 when asked
      const b64 = await page.evaluate(async (q) => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d'); for (let i = 0; i < 64; i++) { g.fillStyle = ((i >> 3) + i) % 2 ? '#a8754f' : '#eadab9'; g.fillRect(100 + (i & 7) * 75, (i >> 3) * 75, 75, 75); } void q; return c.toDataURL('image/jpeg').split(',')[1]; }, 0);
      let b = Buffer.from(b64, 'base64');
      if (o && o.exif) { const x = Buffer.from('457869660000' + '4d4d002a00000008' + '0001' + '011200030000000100060000' + '00000000', 'hex'), h = Buffer.from([0xff, 0xe1, 0, x.length + 2]); b = Buffer.concat([b.subarray(0, 2), h, x, b.subarray(2)]); }
      if (o && o.huge) b = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x2e, 0xe0, 0x3e, 0x80, 3, ...Array(40).fill(0)]);
      if (o && o.junk) b = Buffer.from('not a picture');
      await page.setInputFiles('#scPick', { name: 'b.jpg', mimeType: 'image/jpeg', buffer: b });
    };
    t.read = async () => { await t.photo(); await page.waitForSelector('.scan-stage canvas'); await page.tap('[data-sc="read"]'); await page.waitForFunction(() => document.getElementById('scBoard') || document.querySelector('.scan-note'), null, { timeout: 20000 }); };
    t.shot = (n) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `${vp.join('x')}-${n}.png`) }) : null);
    t.over = () => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector('#scanUi').scrollWidth) - innerWidth);
    t.small = () => page.evaluate(() => [...document.querySelectorAll('#scanUi button, #scanUi a, #scanUi summary, #scanUi label, #modal button')].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return [e.getAttribute('aria-label') || e.innerText.trim().slice(0, 20), Math.round(r.width), Math.round(r.height)]; }).filter((x) => x[1] < 44 || x[2] < 44));
    return t;
  }

  for (const vp of VPS) {
    const N = vp.join('x') + ' ';
    { // ---- the whole flow
      const t = await open(vp), { page } = t;
      log(N + 'nothing of the scanner is loaded before it is opened', t.asked.length === 0, t.asked.join());
      await t.scan(); let s = await t.text();
      log(N + 'asks before the download and says its size once', (s.match(/\d+ MB/g) || []).length === 2 && !t.asked.some((u) => /scan\//.test(u)), s.match(/[^\n]*MB[^\n]*/)[0]);
      log(N + 'says that it is not for serious games and that the photo stays here', /Not for use during a rated or serious game/.test(s) && /never leaves this device/.test(s));
      log(N + 'start: nothing sideways, targets 44 px', (await t.over()) <= 0 && !(await t.small()).length, JSON.stringify(await t.small())); await t.shot('start');
      t.model = 'slow'; await page.tap('[data-sc="get"]'); await page.waitForSelector('.scan-bar'); await t.shot('download'); await sleep(400); await page.tap('.scan-acts [data-sc="start"]'); await page.waitForSelector('[data-sc="get"]');
      log(N + 'cancelled download keeps nothing', await page.evaluate(async () => !(await caches.has('chess-scan-v1')))); t.model = 'ok';
      await t.get(); log(N + 'download is kept in its own cache', await page.evaluate(async () => (await (await caches.open('chess-scan-v1')).keys()).length === 3));
      await t.photo({ exif: true }); await page.waitForSelector('.scan-stage canvas');
      log(N + 'EXIF rotation applied', await page.evaluate(() => { const c = document.querySelector('.scan-stage canvas'); return c.height > c.width; }));
      await page.tap('[data-sc="turn"]'); await sleep(100); log(N + 'the photo can be turned', await page.evaluate(() => { const c = document.querySelector('.scan-stage canvas'); return c.width > c.height; }));
      const cdp = await t.ctx.newCDPSession(page), box = () => page.evaluate(() => ScanUI._x.box.slice()), h = await page.evaluate(() => { const r = document.querySelector('.scan-corner').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }), b0 = await box();
      const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await touch('touchStart', h[0], h[1]); await touch('touchMove', h[0] + 20, h[1] + 15); await touch('touchMove', h[0] + 40, h[1] + 30); await touch('touchEnd'); const b1 = await box();
      log(N + 'a corner follows the finger', b1[0] > b0[0] + 0.03 && b1[1] > b0[1] + 0.03 && b1[2] === b0[2], JSON.stringify(b1.map((x) => +x.toFixed(2))));
      log(N + 'frame: fits the screen, targets 44 px', (await t.over()) <= 0 && !(await t.small()).length && await page.evaluate(() => { const r = document.querySelector('.scan-foot [data-sc="read"]').getBoundingClientRect(), f = document.querySelector('.scan-stage').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && f.bottom <= innerHeight; }), JSON.stringify(await t.small())); await t.shot('frame');
      await page.tap('[data-sc="read"]'); await page.waitForSelector('#scBoard'); await sleep(100); s = await t.text();
      log(N + 'unsure squares in words, shape and label', /Not sure about a7, c4, f3, c1 /.test(s) && await page.evaluate(() => document.querySelectorAll('#scBoard .scan-q').length === 4 && /not sure/.test(document.querySelector('#scBoard [data-i="45"]').getAttribute('aria-label'))));
      log(N + 'result: nothing sideways, targets 44 px', (await t.over()) <= 0 && !(await t.small()).length, JSON.stringify(await t.small())); await t.shot('result');
      log(N + 'both turn buttons are whole, and none looks chosen', await page.evaluate(() => { const s = document.querySelector('#scanUi .scan-side') || document.getElementById('scanUi'), m = s.getBoundingClientRect(); return [...document.querySelectorAll('#scanUi [data-turn]')].every((e) => { const r = e.getBoundingClientRect(); return r.width > 80 && r.right <= Math.min(innerWidth, m.right) + 1 && e.scrollWidth <= e.clientWidth + 1 && ![...e.querySelectorAll('.pc')].some((x) => x.offsetWidth); }); }));
      await page.tap('[data-sc="go"]'); await sleep(150); log(N + 'asks whose turn it is', /Choose whose turn it is/.test(await t.text()) && await page.evaluate(() => !document.querySelector('#scanUi').hidden && !document.querySelector('#scanUi [data-turn].on')));
      await page.tap('#scBoard [data-i="45"]'); await page.waitForSelector('#modal .scan-pal'); await sleep(400); log(N + 'the picker says what else it could be', /but it could also be a white knight/.test(await page.evaluate(() => document.getElementById('modal').innerText)) && !(await t.small()).length, JSON.stringify(await t.small())); await t.shot('pick');
      await page.tap('#modal [data-p="wN"]'); await sleep(100);
      log(N + 'the wrong piece is corrected and its mark goes', await page.evaluate(() => /f3, white knight$/.test(document.querySelector('#scBoard [data-i="45"]').getAttribute('aria-label'))));
      log(N + 'and the marks of a third bishop go with it', /Not sure about a7 /.test(await t.text()));
      await page.tap('#scBoard [data-i="60"]'); await page.tap('#modal [data-p=""]'); await sleep(100); log(N + 'missing king explained at once, squares still work', /White has no king/.test(await t.text()));
      await page.tap('[data-turn="b"]'); await page.tap('[data-sc="go"]'); await sleep(100); log(N + 'and it blocks the analysis', await page.evaluate(() => !document.querySelector('#scanUi').hidden));
      await page.tap('#scBoard [data-i="60"]'); await page.tap('#modal [data-p="wK"]'); await sleep(100); log(N + 'king back: no message', !(await page.evaluate(() => { const e = document.getElementById('scErr'); return !e.hidden; })));
      const first = () => page.evaluate(() => document.querySelector('#scBoard .se-sq').dataset.i); await page.tap('[data-sc="flip"]'); const f1 = await first(); await page.tap('[data-sc="flip"]'); log(N + 'the board turns', f1 === '63' && (await first()) === '0');
      await page.tap('.scan-more summary'); await sleep(100); log(N + 'castling guessed from kings and rooks', await page.evaluate(() => [...document.querySelectorAll('.scan-more [data-ck]')].every((x) => x.checked)));
      await page.tap('.scan-more label'); await t.shot('castling'); log(N + 'details: targets 44 px', !(await t.small()).length, JSON.stringify(await t.small()));
      await page.tap('[data-sc="go"]'); await page.waitForFunction(() => document.querySelector('#scanUi').hidden, null, { timeout: 5000 });
      const fen = await page.evaluate(() => Chess.toFEN(positions[0], 1)); log(N + 'the analysis board has the corrected position', fen === `${TRUE} b Qkq - 0 1`, fen);
      log(N + 'photo and worker are let go', await page.evaluate(() => !ScanUI._x.photo && !ScanUI._x.worker));
      const got = await page.waitForFunction(() => anaSt && anaSt.rows && anaSt.rows[0] && document.querySelector('#boardWrap svg line, #boardWrap svg path, #boardWrap svg polygon'), null, { timeout: 45000 }).then(() => true, () => false);
      log(N + 'best move, score and arrow from the engine', got, await page.evaluate(() => (anaSt && anaSt.rows && anaSt.rows[0] ? anaSt.rows[0].san : ''))); await sleep(300); await t.shot('analysis');
      await page.tap('#anaScanBtn'); await page.waitForSelector('[data-sc="last"]'); await page.tap('[data-sc="last"]'); await page.waitForSelector('#scBoard');
      log(N + 'the last scan can be corrected from the analysis board', await page.evaluate(() => document.querySelector('#scanUi [data-turn="b"]').classList.contains('on')));
      await page.tap('.scan-row [data-sc="start"]'); await page.waitForSelector('[data-sc="cam"]'); log(N + 'and a new scan needs no new download', true);
      log(N + 'no page errors', !t.errs.length, t.errs.join(' | ')); await t.ctx.close();
    }
    // ---- the phone's Back button (back.js): one step back each time, and the page stays while a scan is open
    {
      const t = await open(vp), { page } = t, url = page.url(), title = () => page.evaluate(() => (document.querySelector('#scanUi').hidden ? 'closed' : document.getElementById('scT').textContent) + (document.getElementById('modal').style.display === 'flex' ? ' + picker' : '')), seen = [];
      const back = async () => { await page.evaluate(() => history.back()); await sleep(350); seen.push(page.url() === url ? await title() : 'left the page'); };
      await t.scan(); t.model = 'slow'; await page.tap('[data-sc="get"]'); await sleep(200); await back(); t.model = 'ok'; await page.waitForSelector('[data-sc="get"]');
      await t.get(); await t.read(); await page.tap('#scBoard [data-i="45"]'); await page.waitForSelector('#modal .scan-pal'); await sleep(100); await back(); await back();
      t.answer = { ...GOOD, wait: 5000 }; await page.tap('[data-sc="read"]'); await sleep(200); await back(); await back(); await back();
      log(N + 'Back goes one step back and never leaves the page', seen.join() === 'Scan a board,Check the position,Frame the board,Frame the board,Scan a board,closed', seen.join(', '));
      log(N + 'Back: photo and worker are let go, no page errors', await page.evaluate(() => !ScanUI._x.photo && !ScanUI._x.worker) && !t.errs.length, t.errs.join()); await t.ctx.close();
    }
    // ---- messages
    const say = async (name, re, prep, init) => { const t = await open(vp, init); try { await prep(t); await sleep(150); const s = await t.text(); log(N + 'message: ' + name, re.test(s) && (await t.over()) <= 0 && !(await t.small()).length && !t.errs.length, (s.match(re) || [s.slice(0, 200)])[0] + ' ' + JSON.stringify(await t.small()) + t.errs.join()); await t.shot('msg-' + name.replace(/\W+/g, '-')); } catch (e) { log(N + 'message: ' + name, false, String(e).slice(0, 200)); } await t.ctx.close(); };
    const reads = (a) => async (t) => { t.answer = a; await t.scan(); await t.get(); await t.read(); };
    const loads = (m) => async (t) => { t.model = m; await t.scan(); await page_(t); }, page_ = async (t) => { await t.page.tap('[data-sc="get"]'); await t.page.waitForSelector('.scan-note', { timeout: 20000 }); };
    await say('download failed', /could not be downloaded\. Nothing was saved/, loads('error'));
    await say('model not on the server', /Scanning is not available yet/, async (t) => { t.model = 'missing'; await t.scan(); await t.page.waitForSelector('.scan-note'); if (await t.page.$('[data-sc="get"]')) throw new Error('a download is offered'); });
    await say('model gone when the download starts', /Scanning is not available yet/, loads('gone'));
    await say('server not reached', /could not reach the board reader/, async (t) => { t.model = 'down'; await t.scan(); await t.page.waitForSelector('.scan-note'); });
    await say('wrong file', /could not be downloaded\. Nothing was saved/, loads('other'));
    await say('connection lost', /The connection was lost/, async (t) => { t.model = 'cut'; await t.scan(); await t.page.tap('[data-sc="get"]'); await sleep(500); await t.ctx.setOffline(true); await t.page.waitForSelector('.scan-note', { timeout: 20000 }); });
    await say('offline without the reader', /You are offline and the board reader is not on this device yet/, async (t) => { await t.scan(); await t.page.evaluate(() => ScanUI.close()); await t.ctx.setOffline(true); await t.page.tap('[data-h="scan"]'); });
    await say('no board', /could not find a chessboard/, reads({ logits: Array(832).fill(0) }));
    await say('too dark', /too dark/i, reads({ logits: Array(832).fill(0), pic: { mean: 10, sharp: 100 } }));
    await say('blurred', /blurred/i, reads({ logits: Array(832).fill(0), pic: { mean: 120, sharp: 1 } }));
    const half = {}; for (let i = 0; i < 20; i++) half[S.squareName(i)] = 'B';
    await say('mostly a guess', /not sure of 20 of the 64 squares/, reads({ logits: LOGITS(TRUE, half) }));
    await say('too little memory', /ran out of memory/, reads({ loadError: 'memory' }));
    await say('reader does not start', /could not run the board reader/, reads('broken'));
    await say('unsupported browser', /cannot run the board reader/, (t) => t.scan(), () => { WebAssembly.validate = () => false; });
    await say('photo too large', /192 megapixels/, async (t) => { await t.scan(); await t.get(); await t.photo({ huge: true }); await t.page.waitForSelector('.scan-note'); });
    await say('not a photo', /not a photo that the browser can open/, async (t) => { await t.scan(); await t.get(); await t.photo({ junk: true }); await t.page.waitForSelector('.scan-note'); });
  }
  await browser.close(); srv.kill(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
