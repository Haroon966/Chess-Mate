#!/usr/bin/env node
/* The other game modes in a browser (Playwright global module + system Chrome / chromium):
 *   node game/scripts/test-modes.js [--only koth,zh,fog,standard] [--shots <dir>]
 * For each mode on phones and in landscape: the choice on Play and Two players, "How it works", a game against a bot, a game for two on
 * one phone, the result, history, stepping through, reload, layout (no sideways scroll, 44 px targets). Exit code 1 when a check fails.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright')); }
const GAME = path.resolve(__dirname, '..'), arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const SHOTS = arg('--shots') && path.resolve(arg('--shots')), ONLY = arg('--only');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const log = (n, ok, d) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (d != null && d !== '' ? '  ' + d : '')); };
const srv = cp.spawn('python3', ['-I', '-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], { cwd: GAME });
const portP = new Promise((res) => { const on = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) res(+m[1]); }; srv.stdout.on('data', on); srv.stderr.on('data', on); });
process.on('exit', () => { try { srv.kill(); } catch (e) {} });
const exe = () => (process.env.PW_BUNDLED_CHROMIUM ? undefined : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p)));
const PHONE = [360, 640], SIZES = [[320, 568], [360, 640], [390, 844], [640, 360], [568, 320]];

(async () => {
  const BASE = `http://127.0.0.1:${await Promise.race([portP, sleep(8000).then(() => { throw new Error('http.server did not start'); })])}/`;
  const browser = await chromium.launch({ executablePath: exe(), args: ['--no-sandbox', '--disable-gpu', '--mute-audio'] });
  // a phone with its own storage. store: extra localStorage values
  async function phone([width, height], store) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, isMobile: true, hasTouch: true });
    await ctx.addInitScript((st) => { try { for (const [k, v] of Object.entries(st)) if (localStorage.getItem(k) === null) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch (e) {} },
      Object.assign({ chessCoach: { setup: true, off: false, level: 'friendly', coach: 'ayesha', voice: 'en', cap: 'en', volume: 1, muted: true } }, store));
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) p.errs.push(m.text()); });
    p.open = async (q) => { await p.goto(BASE + q); if (/^game/.test(q)) await p.waitForFunction(() => typeof positions !== 'undefined' && positions); await sleep(250); };
    p.shot = async (n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, n + '.png') }); };
    p.xy = (n) => p.evaluate((s) => { const i = (8 - +s[1]) * 8 + s.charCodeAt(0) - 97, r = document.getElementById('board').children[flipped ? 63 - i : i].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, n);
    p.tapSq = async (n) => { const [x, y] = await p.xy(n); await p.touchscreen.tap(x, y); };
    p.mv = async (a, b) => { await p.tapSq(a); await p.tapSq(b); await sleep(60); };
    p.end = async () => { log(p.what + ': no page errors', !p.errs.length, p.errs.join(' | ')); await ctx.close(); };
    p.layout = (n) => p.evaluate(() => {
      const box = (e) => e.getBoundingClientRect(), W = innerWidth, H = innerHeight;
      const small = [...document.querySelectorAll('button, a[href], input[type=radio]')].filter((e) => e.offsetParent && getComputedStyle(e).visibility !== 'hidden' && !e.closest('#moves')).map((e) => (e.matches('input') ? e.closest('label') : e))
        .filter((e) => { const r = box(e); return r.width && r.bottom > 0 && r.top < H && (r.height < 43.5 || r.width < 43.5); }).map((e) => (e.id || e.className || e.textContent).toString().slice(0, 30) + ' ' + Math.round(box(e).width) + 'x' + Math.round(box(e).height));
      const b = document.getElementById('board'), br = b && box(b);
      return { side: document.documentElement.scrollWidth > W + 1, small, board: br ? Math.round(br.width) : null, inView: !br || (br.left >= -1 && br.right <= W + 1 && br.top >= -1 && br.bottom <= H + 1) };
    }).then((l) => { log(`${p.what}: ${n}: no sideways scroll, targets 44 px`, !l.side && !l.small.length && l.inView, `board ${l.board} ${l.small.join('; ')}${l.side ? ' SCROLLS' : ''}`); return l; });
    return p;
  }
  const seen = { chessModesSeen: { koth: 1, zh: 1, fog: 1 } };
  const F = (mode, o) => `game.html?new=${o || 'two'}&variant=${mode}`;
  const from = (p, fen) => p.evaluate((f) => newGame(f), fen); // the same game from another position
  // ---- the same for every mode: Play page and Two players page -> choice -> game, first-time rules
  async function choose(id, name, extra) {
    for (const [file, row, store] of [['play.html', '#bkMode', 'chessMode'], ['two-player.html', '#ckMode', 'chessModeTwo']]) {
      const p = await phone(PHONE); p.what = `${id} ${file}`;
      await p.open(file); log(p.what + ': Standard is the default', /Standard/.test(await p.textContent(row)));
      if (file === 'play.html') { await p.$eval(row, (e) => e.scrollIntoView({ block: 'center' })); await p.shot(`${id}-1-play-row`); }
      await p.click(row); await p.click(`input[name=gmode][value=${id}] ~ .cklab`); await p.layout('mode list');
      if (file === 'play.html') await p.shot(`${id}-2-choice`);
      await p.click('.mhow'); log(p.what + ': rules on demand', new RegExp(name).test(await p.textContent('#modal')));
      await p.goBack(); await sleep(150); log(p.what + ': Back closes the rules first', !(await p.isVisible('#modal')) && await p.isVisible('#modelist'));
      await p.click('.mhow'); await p.click('#modal button'); await p.click('.ckgo[data-act]');
      log(p.what + ': choice shown and kept', new RegExp(name).test(await p.textContent(row)) && (await p.evaluate((k) => localStorage.getItem(k), store)) === id);
      await p.evaluate(() => localStorage.removeItem('chessModesSeen'));
      await p.click(file === 'play.html' ? '#goBtn' : '#ckstart'); await p.waitForFunction(() => typeof positions !== 'undefined' && positions && document.getElementById('modal').style.display === 'flex'); await sleep(200);
      log(p.what + ': first game shows the rules', new RegExp(name).test(await p.textContent('#modal')) && await p.evaluate((v) => cfg.variant === v && last().v === v, id));
      if (file === 'play.html') await p.shot(`${id}-3-how-it-works`);
      await p.click('#modal .primary'); if (extra) await extra(p, file);
      await p.reload(); await p.waitForFunction(() => typeof positions !== 'undefined' && positions); await sleep(300);
      log(p.what + ': rules are not shown again', !(await p.isVisible('#modal')));
      await p.end();
    }
  }
  const state = (p) => p.evaluate(() => ({ n: moves.length, sans: sans.join(' '), over, text: result && result.text, turn: last().turn, v: last().v, status: document.getElementById('status').textContent }));
  const history = async (p, name) => { // My Games: name of the mode, no analysis; open it and step through
    const id = await p.evaluate(() => gameId), n = await p.evaluate(() => moves.length);
    log(p.what + ': rating untouched', await p.evaluate(() => { const r = window.Rating && Rating.state(); return !r || !r.n; }));
    await p.open('history.html'); const row = await p.textContent('.gr'); log(p.what + ': history names the mode', row.includes(name), row.replace(/\s+/g, ' ').slice(0, 90));
    await p.shot(p.what.split(' ')[0] + '-7-history');
    await p.click('[data-gr=menu]'); const menu = await p.textContent('#grSheet'); log(p.what + ': no analysis offered', /Open game/.test(menu) && !/nalys/.test(menu)); await p.keyboard.press('Escape');
    await p.open('game.html?review=' + id); log(p.what + ': opens at the start', await p.evaluate((k) => view === 0 && moves.length === k && document.body.classList.contains('rv-mode'), n));
    for (let i = 0; i < n; i++) { await p.evaluate(() => goto(view + 1)); } log(p.what + ': steps to the end', await p.evaluate(() => view === positions.length - 1));
    await p.layout('stepping through'); await p.evaluate(() => goto(Math.min(3, positions.length - 1))); await p.shot(p.what.split(' ')[0] + '-8-step-through');
    await p.click('#gbOpt'); const o = await p.textContent('#modal'); log(p.what + ': options have no engine rows', !/ngine|nalys/.test(o)); await p.keyboard.press('Escape');
  };
  const T = {};

  T.koth = async () => {
    await choose('koth', 'King of the hill');
    { // two players: marks, a plain win, history
      const p = await phone(PHONE, seen); p.what = 'koth two players'; await p.open(F('koth'));
      log(p.what + ': four marked squares', await p.evaluate(() => [...document.querySelectorAll('.hillm')].map((e) => +e.parentNode.dataset.i).sort((a, b) => a - b).join()) === '27,28,35,36');
      log(p.what + ': coach, evaluation bar, review are off', await p.evaluate(() => ['coachBox', 'eval', 'reviewBtn', 'hintBtn'].every((i) => !document.getElementById(i).offsetParent)));
      for (const [a, b] of [['e2', 'e3'], ['e7', 'e6'], ['e1', 'e2'], ['e8', 'e7'], ['e2', 'd3'], ['h7', 'h6']]) await p.mv(a, b);
      await p.evaluate(() => $('flipBtn').click()); log(p.what + ': marks stay on the squares when flipped', await p.evaluate(() => [...document.querySelectorAll('.hillm')].map((e) => +e.parentNode.dataset.i).sort((a, b) => a - b).join()) === '27,28,35,36'); await p.evaluate(() => $('flipBtn').click());
      await p.reload(); await p.waitForFunction(() => typeof positions !== 'undefined' && positions); await sleep(200); log(p.what + ': resumes after closing', await p.evaluate(() => moves.length === 6 && last().v === 'koth'));
      await p.evaluate(() => takeback()); log(p.what + ': take back', (await state(p)).n === 5); await p.mv('h7', 'h6'); await p.shot('koth-4-mid-game');
      await p.tapSq('d3'); log(p.what + ': the hill is offered as a move', await p.evaluate(() => document.querySelector('.sq[data-i="35"]').classList.contains('hint'))); await p.tapSq('d4'); await sleep(900);
      const s = await state(p); log(p.what + ': king on d4 wins', s.over && s.text === "White's king reached the middle", JSON.stringify(s));
      log(p.what + ': result sheet says why', /White won/.test(await p.textContent('#modal')) && /White's king reached the middle/.test(await p.textContent('#modal')) && !/Review/.test(await p.textContent('#modal'))); await p.shot('koth-5-result');
      const pgn = await p.evaluate(() => PGN.build(currentGame())); log(p.what + ': PGN names the mode', /\[Variant "King of the Hill"\]/.test(pgn) && /1-0/.test(pgn));
      log(p.what + ': the PGN loads again as this mode', await p.evaluate((t) => { closeModal(); importText(t); return cfg.variant === 'koth' && over && result.text === "White's king reached the middle"; }, pgn));
      await p.open('history.html'); await p.open('game.html'); await p.open(F('koth')); for (const [a, b] of [['e2', 'e3'], ['e7', 'e6'], ['e1', 'e2'], ['e8', 'e7'], ['e2', 'd3'], ['h7', 'h6'], ['d3', 'd4']]) await p.mv(a, b); await sleep(300);
      await history(p, 'King of the hill'); await p.end();
    }
    { // against a bot: resign, new game, clock, draw offer
      const p = await phone(PHONE, seen); p.what = 'koth bot'; await p.open(F('koth', 'bot') + '&bot=chloe&color=w&tc=5%2B0'); await p.mv('e2', 'e4');
      await p.waitForFunction(() => moves.length >= 2, null, { timeout: 20000 }); log(p.what + ': bot answers', true, (await state(p)).sans); await p.mv('d2', 'd4'); await p.waitForFunction(() => moves.length >= 4, null, { timeout: 20000 });
      log(p.what + ': clock runs', await p.evaluate(() => clk && clk.run === 'w')); await p.evaluate(() => takeback()); log(p.what + ': take back undoes both moves', (await state(p)).n === 2);
      await p.evaluate(() => offerDraw()); await sleep(100); log(p.what + ': bot answers a draw offer', /draw/.test(await p.textContent('#toast')));
      await p.evaluate(() => resign()); await p.click('#modal .danger'); await sleep(800); const t = await p.textContent('#modal'); log(p.what + ': resign, and no rating change', /You resigned/.test(t) && /do not change your rating/.test(t)); await p.shot('koth-6-bot-result');
      log(p.what + ': stored as unrated', await p.evaluate(() => { const r = Store.history.list()[0]; return r.variant === 'koth' && !!r.unrated && !Rating.state().n; }));
      await p.evaluate(() => { closeModal(); $('newBtn').click(); }); log(p.what + ': New game keeps the mode', await p.evaluate(() => last().v === 'koth' && !moves.length));
      await p.evaluate(() => { clk.w = 1; clk.run = 'w'; clk.t0 = Date.now(); }); await sleep(400); log(p.what + ': losing on time', /Black wins on time/.test((await state(p)).text || '')); await p.end();
    }
    { // layouts
      for (const s of SIZES) { const p = await phone(s, seen); p.what = 'koth ' + s.join('x'); await p.open(F('koth')); await p.mv('e2', 'e4'); await p.layout('board'); if (s[0] === 640) await p.shot('koth-9-landscape'); await p.end(); }
    }
  };
  T.zh = async () => {
    await choose('zh', 'Crazyhouse');
    const HAND = (p, c, t) => `.hand [data-h="${64 + 'PNBRQ'.indexOf(t)}"]`, box = (c) => `#${c === 'w' ? 'botBar' : 'topBar'}`;
    const tapHand = async (p, c, t) => { const r = await p.locator(`${box(c)} ${HAND(p, c, t)}`).boundingBox(); await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); await sleep(60); };
    const dragHand = async (p, c, t, to, stop) => {
      const r = await p.locator(`${box(c)} ${HAND(p, c, t)}`).boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2, [u, v] = await p.xy(to), s = await p.context().newCDPSession(p);
      const e = (type, q) => s.send('Input.dispatchTouchEvent', { type, touchPoints: q ? [{ x: q[0], y: q[1] }] : [] });
      await e('touchStart', [x, y]); for (let k = 1; k <= 6; k++) await e('touchMove', [x + (u - x) * k / 6, y + (v + 48 - y) * k / 6]); if (stop) await stop(); await e('touchEnd'); await sleep(80);
    };
    {
      const p = await phone(PHONE, seen); p.what = 'zh two players'; await p.open(F('zh') + '&tc=5%2B0');
      log(p.what + ': both hands start empty', await p.evaluate(() => document.querySelectorAll('.hp.none:disabled').length === 10));
      for (const [a, b] of [['e2', 'e4'], ['d7', 'd5'], ['e4', 'd5'], ['d8', 'd5']]) await p.mv(a, b);
      log(p.what + ': captured pawns are in the hands', await p.evaluate(() => last().hand.w[0] === 1 && last().hand.b[0] === 1 && document.querySelector('#botBar .hp b').textContent === '1'));
      log(p.what + ': only the side to move can use its hand', await p.evaluate(() => document.querySelector('#topBar .hp').disabled && !document.querySelector('#botBar .hp').disabled));
      await tapHand(p, 'w', 'P'); log(p.what + ': the squares for a pawn drop are marked, not the first and last rank', await p.evaluate(() => { const l = [...document.querySelectorAll('.sq.hint')].map((e) => +e.dataset.i); return l.length === 33 && !l.some((i) => i < 8 || i > 55); }), await p.evaluate(() => document.querySelectorAll('.sq.hint').length));
      await p.shot('zh-4-mid-game'); await tapHand(p, 'w', 'P'); log(p.what + ': a second tap puts it back', await p.evaluate(() => selected === -1 && !document.querySelector('.sq.hint')));
      await tapHand(p, 'w', 'P'); await p.tapSq('e4'); log(p.what + ': tap, then square', await p.evaluate(() => sans[4] === 'P@e4' && last().board[36] === 'wP' && !last().hand.w[0]), await p.evaluate(() => sans.join(' ')));
      await dragHand(p, 'b', 'P', 'd3', async () => p.shot('zh-4b-drag')); log(p.what + ': drag to a square', await p.evaluate(() => sans[5] === 'P@d3' && !document.getElementById('ghost')), await p.evaluate(() => sans.join(' ')));
      await p.mv('c2', 'd3'); await p.mv('d5', 'd3'); await p.mv('f1', 'd3'); log(p.what + ': the queen is in the hand', await p.evaluate(() => last().hand.w.join() === '1,0,0,0,1'));
      await dragHand(p, 'b', 'P', 'e4'); log(p.what + ': a drop on a piece is refused, the piece stays chosen', await p.evaluate(() => moves.length === 9 && selected === 64)); await tapHand(p, 'b', 'P');
      await p.evaluate(() => takeback()); log(p.what + ': take back empties the hand again', await p.evaluate(() => last().hand.w.join() === '1,0,0,0,0' && last().board[43] === 'bQ')); await p.mv('f1', 'd3'); await p.mv('a7', 'a6');
      await p.reload(); await p.waitForFunction(() => typeof positions !== 'undefined' && positions); await sleep(200); log(p.what + ': hands and drops come back after closing', await p.evaluate(() => moves.length === 10 && last().hand.w.join() === '1,0,0,0,1' && sans[4] === 'P@e4'));
      await p.evaluate(() => { document.querySelector('#botBar [data-h="68"]').focus(); }); await p.keyboard.press('Enter'); await p.evaluate(() => { const c = document.getElementById('board').children; kbSq = 19; c[19].focus(); }); const aria = await p.evaluate(() => document.getElementById('board').children[19].getAttribute('aria-label'));
      await p.keyboard.press('Enter'); log(p.what + ': keyboard drop', await p.evaluate(() => sans[10] === 'Q@d6') && /legal move/.test(aria), aria + ', ' + await p.evaluate(() => sans[10]));
      await p.evaluate(() => goto(4)); log(p.what + ': earlier positions show the hands of then', await p.evaluate(() => document.querySelector('#botBar .hp b').textContent === '1' && document.querySelector('#botBar .hp').disabled)); await p.end();
    }
    {
      const p = await phone(PHONE, seen); p.what = 'zh result'; await p.open(F('zh')); await from(p, '6k1/5ppp/8/8/8/8/8/4K2R[R] w - -'); await tapHand(p, 'w', 'R'); await p.tapSq('e8'); await sleep(900);
      const s = await state(p); log(p.what + ': mate by a drop', s.over && s.sans === 'R@e8#' && /Checkmate/.test(s.text), JSON.stringify(s)); await p.shot('zh-5-result');
      const pgn = await p.evaluate(() => PGN.build(currentGame())); log(p.what + ': PGN', /\[Variant "Crazyhouse"\]/.test(pgn) && /R@e8#/.test(pgn), pgn.split('\n').slice(-2).join(' '));
      log(p.what + ': the PGN loads again', await p.evaluate((t) => { closeModal(); importText(t); return cfg.variant === 'zh' && over && sans[0] === 'R@e8#'; }, pgn)); await p.end();
    }
    { // a short whole game, for My Games
      const p = await phone(PHONE, seen); p.what = 'zh history'; await p.open(F('zh')); for (const [a, b] of [['e2', 'e4'], ['d7', 'd5'], ['e4', 'd5'], ['d8', 'd5']]) await p.mv(a, b); await tapHand(p, 'w', 'P'); await p.tapSq('d6');
      await p.evaluate(() => setResult({ winner: 'w', kind: 'resign', text: 'Black resigned: White wins' })); await sleep(300); await history(p, 'Crazyhouse'); await p.end();
    }
    {
      const p = await phone(PHONE, seen); p.what = 'zh bot'; await p.open(F('zh', 'bot') + '&bot=tariq&color=w&tc=10%2B0'); await from(p, 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR[Nq] w KQkq -'); await p.mv('e4', 'd5');
      await p.waitForFunction(() => moves.length >= 2, null, { timeout: 20000 }); log(p.what + ': bot answers', true, (await state(p)).sans); log(p.what + ': its hand cannot be touched', await p.evaluate(() => !document.querySelector('#topBar [data-h]')));
      await tapHand(p, 'w', 'N'); await p.evaluate(() => click(legalNow.find((m) => m.drop === 'N').to)); await p.waitForFunction(() => moves.length >= 4, null, { timeout: 20000 }); log(p.what + ': bot answers a drop', true, (await state(p)).sans); await p.shot('zh-6-bot'); await p.end();
    }
    for (const s of SIZES) { const full = 'r1b1k2r/ppp2ppp/8/8/8/8/PPP2PPP/R1B1K2R[QRBNPPPqrbnpp] w - -';
      for (const o of ['two', 'bot']) { const p = await phone(s, seen); p.what = `zh ${o} ${s.join('x')}`; await p.open(F('zh', o) + '&bot=zain&color=w&tc=' + encodeURIComponent('10+0')); await from(p, full); await p.layout('board, full hands, clock');
        log(p.what + ': the bars fit', await p.evaluate(() => ['topBar', 'botBar'].every((i) => { const b = document.getElementById(i); return b.scrollWidth <= b.clientWidth + 1 && [...b.children].filter((e) => e.getClientRects().length).every((e) => e.getBoundingClientRect().right <= innerWidth + 1); }))); await p.shot(`zh-9-${o}-${s.join('x')}`); await p.end(); } }
  };
  T.fog = async () => {
    await choose('fog', 'Fog of war');
    // what the page shows and says about the board: all of its HTML, without the elements that count time
    const page = (p) => p.evaluate(() => { const d = document.body.cloneNode(true); d.querySelectorAll('script, style, .clock, #toast').forEach((e) => e.remove()); return d.innerHTML.replace(/focus-visible/g, ''); });
    const squares = (p) => p.evaluate(() => ({ dark: [...document.querySelectorAll('.sq.fogsq')].map((e) => +e.dataset.i), img: [...document.querySelectorAll('.sq.fogsq img')].length, aria: [...document.querySelectorAll('.sq.fogsq')].every((e) => /, hidden/.test(e.getAttribute('aria-label')) && !/white|black|empty/.test(e.getAttribute('aria-label'))) }));
    const uncover = async (p) => { await p.waitForSelector('#fogShow'); await p.tap('#fogShow'); await sleep(80); };
    { // two players: the cover, the views, taking the king
      const p = await phone(PHONE, seen); p.what = 'fog two players'; await p.open(F('fog') + '&tc=5%2B0');
      let q = await squares(p); log(p.what + ': the first view is dark from the fifth rank up', q.dark.length === 32 && q.dark.every((i) => i < 32) && !q.img && q.aria, q.dark.length);
      await p.tapSq('e7'); log(p.what + ': tapping a dark square shows nothing', await p.evaluate(() => selected === -1 && !document.querySelector('.hint, .sel')));
      await p.shot('fog-0-first-view'); await p.mv('e2', 'e4'); log(p.what + ': a moment to see the move, but no second one', !(await p.$('#fogCover'))); await p.mv('d2', 'd4'); await p.tapSq('e7');
      log(p.what + ': the other side cannot be moved before the cover', await p.evaluate(() => moves.length === 1 && selected === -1)); await p.waitForSelector('#fogCover'); await sleep(100); await p.shot('fog-5-cover');
      log(p.what + ': the cover names the next player and fills the screen', /Pass the phone to Black/.test(await p.textContent('#fogCover')) && await p.evaluate(() => { const r = document.getElementById('fogCover').getBoundingClientRect(); return r.width === innerWidth && r.height === innerHeight && [[5, 5], [180, 300], [350, 630]].every(([x, y]) => document.elementFromPoint(x, y).closest('#fogCover')); }));
      q = await squares(p); log(p.what + ': nothing behind the cover either', q.dark.length === 64 && !(await p.$('#board .sq img')) && !(await p.evaluate(() => /e4/.test($('moves').textContent)))); await p.layout('cover');
      await p.evaluate(() => { clk.run = 'b'; clk.t0 = Date.now(); }); await sleep(700); log(p.what + ': the clock waits behind the cover', await p.evaluate(() => remain('b') > 299600), await p.evaluate(() => remain('b')));
      await p.keyboard.press('Escape'); await p.keyboard.press('ArrowLeft'); await sleep(50); log(p.what + ': Escape and the arrow keys do not lift it', !!(await p.$('#fogCover')) && !(await p.$('#board .sq img')));
      await p.evaluate(() => { clk.run = null; }); await uncover(p); q = await squares(p);
      log(p.what + ': black sees his own side, at the bottom, and not the white move', await p.evaluate(() => flipped) && q.dark.length === 32 && q.dark.every((i) => i > 31) && !q.img && /\?/.test(await p.textContent('#moves')) && !/e4/.test(await p.evaluate(() => $('moves').innerHTML + $('gameInfo').innerHTML)));
      await p.evaluate(() => openMoveList()); log(p.what + ': also not in the full move list', !/e4/.test(await p.textContent('#mlAll'))); await p.evaluate(() => { closeModal(); openShare(); }); log(p.what + ': no PGN during the game', !(await p.isVisible('#modal')) && /after the game/.test(await p.textContent('#toast')));
      log(p.what + ': no take back', await p.evaluate(() => { takeback(); return moves.length === 1 && $('undoBtn').disabled; }));
      await p.evaluate(() => goto(0)); q = await squares(p); log(p.what + ': stepping back shows the same player\'s view', q.dark.length === 32 && !q.img); await p.evaluate(() => goto(1));
      await p.mv('d7', 'd5'); await uncover(p); await p.mv('e4', 'd5'); log(p.what + ': what you took is listed', await p.evaluate(() => /black_pawn/.test($('botBar').innerHTML) && /\+1/.test($('botBar').textContent))); await uncover(p);
      log(p.what + ': a lost piece: where, but not by which piece', await p.evaluate(() => /\?xd5/.test($('moves').textContent) && !/exd5/.test($('moves').textContent) && document.querySelector('.sq.last').dataset.i === '27' && document.querySelectorAll('.sq.last').length === 1), await p.textContent('#moves'));
      await p.reload(); await p.waitForFunction(() => typeof positions !== 'undefined' && positions); await sleep(300); log(p.what + ': a resumed game starts covered', !!(await p.$('#fogCover')) && !(await p.$('#board .sq img')) && await p.evaluate(() => moves.length === 3));
      await uncover(p); await p.mv('d8', 'd5'); await uncover(p); await p.mv('d1', 'h5'); await uncover(p); await p.mv('h7', 'h6'); await uncover(p); await p.shot('fog-4-mid-game');
      await p.mv('h5', 'f7'); await uncover(p); log(p.what + ': an attacked king gets no warning', await p.evaluate(() => !document.querySelector('.chk, .chkr, .can, .badge') && !/check/i.test($('status').textContent + $('moves').textContent))); await p.mv('a7', 'a6'); await uncover(p);
      await p.mv('f7', 'e8'); await sleep(900); const s = await state(p); log(p.what + ': taking the king wins', s.over && s.text === 'White took the black king', JSON.stringify(s)); q = await squares(p);
      log(p.what + ': the whole board is shown then', !q.dark.length && !/\?/.test(await p.textContent('#moves')) && !(await p.$('#fogCover'))); await p.shot('fog-6-result'); await sleep(1300); log(p.what + ': and no cover comes', !(await p.$('#fogCover')));
      const pgn = await p.evaluate(() => PGN.build(currentGame())); log(p.what + ': PGN', /\[Variant "Fog of War"\]/.test(pgn) && /Qxe8 1-0/.test(pgn)); await p.evaluate(() => closeModal());
      await history(p, 'Fog of war'); q = await squares(p); log(p.what + ': a game from My Games is fully shown', !q.dark.length); await p.end();
    }
    { // Back on the cover leaves the page and never lifts the cover
      const p = await phone(PHONE, seen); p.what = 'fog back'; await p.open('two-player.html'); await p.open(F('fog')); await p.mv('e2', 'e4'); await p.waitForSelector('#fogCover'); await sleep(100); await p.goBack().catch(() => {}); await sleep(600);
      log(p.what + ': the Back button leaves the game', /two-player/.test(p.url()), p.url()); await p.open('game.html?mode=two'); await sleep(150); log(p.what + ': the game is kept, covered', !!(await p.$('#fogCover')) && await p.evaluate(() => moves.length === 1)); await p.end();
    }
    { // against a bot: two games that differ only in hidden pieces look, sound and are sent to the bot the same
      const run = async (reply) => {
        const p = await phone(PHONE, seen); p.what = 'fog bot'; await p.open('play.html'); await p.open(F('fog', 'bot') + '&bot=chloe&color=w&tc=none');
        await p.evaluate((r) => { window.heard = []; const f = window.sfx; window.sfx = (n) => { window.heard.push(n); f(n); }; window.vib = []; navigator.vibrate = (n) => { window.vib.push(n); return true; }; window.anims = []; const a = Element.prototype.animate; Element.prototype.animate = function (k, o) { window.anims.push(JSON.stringify(k)); return a.call(this, k, o); };
          window.asked = []; const l = r.slice(); window.ask = (m) => { window.asked.push(JSON.stringify([m.state, m.history, m.ply])); const t = l.shift(), s = last(); return Promise.resolve({ move: PGN.parseSAN(s, t) }); }; newGame(); gameId = 'same'; }, reply);
        const shots = []; for (const [a, b] of [['e2', 'e4'], ['g1', 'f3'], ['b1', 'c3'], ['a2', 'a3']]) { const n = await p.evaluate(() => moves.length); await p.mv(a, b); shots.push(await page(p)); await p.waitForFunction((k) => moves.length >= k + 2, n); await sleep(350); shots.push(await page(p)); await p.tapSq('c7'); await p.tapSq('c5'); shots.push(await page(p)); }
        const r = await p.evaluate(() => ({ heard: heard.join(), vib: vib.join(), anims: anims.join(), moves: sans.join(' '), asked: asked.slice() })); r.shots = shots; r.p = p; return r;
      };
      // black castles in the first game and shuffles in the second
      const A = await run(['Nh6', 'g6', 'Bg7', 'O-O']), B = await run(['Nh6', 'f6', 'g6', 'Rg8']), p = A.p; p.what = 'fog bot';
      const bad = A.shots.findIndex((h, i) => h !== B.shots[i]); if (bad >= 0) { const x = A.shots[bad], y = B.shots[bad]; let i = 0; while (x[i] === y[i]) i++; console.log(bad, x.slice(i - 150, i + 80), '\n', y.slice(i - 150, i + 80)); }
      log(p.what + ': the page is the same whatever is hidden', bad < 0 && A.moves !== B.moves, `${A.shots.length} pages, ${A.moves} / ${B.moves}`); log(p.what + ': also sounds, vibration and animation', A.heard === B.heard && A.vib === B.vib && A.anims === B.anims, A.heard);
      log(p.what + ': the bot gets its own view only', A.asked.every((t) => { const [s, h] = JSON.parse(t); return s.eyes === 'b' && !h.length && s.board.every((x, i) => !(s.hid[i] && x)); }));
      log(p.what + ': no premove, no squares of the bot', await p.evaluate(() => !premoveMode() && !premove)); await B.p.end(); await p.end();
    }
    { // a bot from the worker, to the end
      const p = await phone(PHONE, seen); p.what = 'fog bot game'; await p.open(F('fog', 'bot') + '&bot=tariq&color=b&tc=10%2B0'); await p.waitForFunction(() => moves.length >= 1, null, { timeout: 20000 });
      log(p.what + ': the bot opens, black sees no white piece', await p.evaluate(() => /^\W*1\.\W*\?/.test($('moves').textContent) && !document.querySelector('#board img[src*=white]')), await p.textContent('#moves'));
      await p.mv('e7', 'e6'); await p.waitForFunction(() => moves.length >= 3, null, { timeout: 20000 }); log(p.what + ': it answers', true); await p.evaluate(() => offerDraw()); await sleep(100); log(p.what + ': answers a draw offer', /draw/.test(await p.textContent('#toast'))); await p.shot('fog-7-bot');
      await p.reload(); await p.waitForFunction(() => typeof positions !== 'undefined' && positions); await sleep(300); let q = await squares(p); log(p.what + ': resumed in the fog, without a cover', q.dark.length > 10 && !q.img && !(await p.$('#fogCover')));
      await p.evaluate(() => resign()); await p.click('#modal .danger'); await sleep(800); q = await squares(p); log(p.what + ': resigning shows the board', !q.dark.length && /do not change your rating/.test(await p.textContent('#modal')));
      log(p.what + ': stored as unrated', await p.evaluate(() => { const r = Store.history.list()[0]; return r.variant === 'fog' && !!r.unrated && !Rating.state().n; })); await p.end();
    }
    for (const s of SIZES) { const p = await phone(s, seen); p.what = 'fog ' + s.join('x'); await p.open(F('fog') + '&tc=5%2B0'); await p.layout('board'); if (s[0] === 640) await p.shot('fog-9-landscape'); await p.mv('e2', 'e4'); await p.waitForSelector('#fogCover'); await p.layout('cover'); log(p.what + ': the cover button is in view', await p.evaluate(() => { const r = document.getElementById('fogShow').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })); await p.end(); }
  };
  T.standard = async () => { // nothing of the modes shows in standard chess, and a game saved before the modes existed still opens
    const old = { v: 1, ana: false, id: 'old1', mode: 'bot', bot: 'chloe', human: 'w', color: 'w', tc: null, fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', flipped: false, moves: [[52, 36, null], [12, 28, null]], clk: null, result: null, fl: {} };
    const p = await phone(PHONE, { chessGameV1: old, chessHistory: [{ id: 'h1', date: 1700000000000, pgn: '[Result "1-0"]\n\n1. e4 e5 2. Qh5 Ke7 3. Qxe5# 1-0', result: '1-0', bot: 'chloe', color: 'w', moves: 5, mode: 'bot', tc: null, reason: 'Checkmate: White wins!' }] }); p.what = 'standard';
    await p.open('game.html?mode=bot'); log(p.what + ': an old saved game resumes', await p.evaluate(() => moves.length === 2 && !cfg.variant && !('v' in last()) && !document.body.dataset.variant));
    log(p.what + ': coach strip is there, no mode marks', await p.isVisible('#coachBox') && !(await p.$('.hillm')) && !(await p.isVisible('#modal')));
    await p.mv('g1', 'f3'); await p.waitForFunction(() => moves.length >= 4, null, { timeout: 20000 }); log(p.what + ': bot plays on', true, (await state(p)).sans);
    await p.open('history.html'); log(p.what + ': old history row', /Analyse/.test(await p.textContent('.gr'))); await p.open('game.html?review=h1'); log(p.what + ': old history game opens with Review', await p.isVisible('#gbMain') && /Review/.test(await p.textContent('#gbMain'))); await p.end();
  };
  for (const k of Object.keys(T)) if (!ONLY || ONLY.split(',').includes(k)) await T[k]();
  await browser.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
