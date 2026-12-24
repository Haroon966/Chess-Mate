#!/usr/bin/env node
/* Phone use test: does every task from start to finish with touch events (Playwright global module + system Chrome).
 *   NODE_PATH=$(npm root -g) node game/scripts/test-mobile-flows.js [--size 390x844] [--only game,puzzles] [--shots <dir>] [--jobs 2]
 *                                                                   [--light] [--reduced] [--text 200] [--list] [--perf]
 * test-mobile.js checks the layout; this one checks that the features work with a thumb: taps go to the point a finger would hit
 * (a covered button fails), pieces are dragged with touch events, the phone's Back button is used, pages are reloaded in the
 * middle of a task. Username import and the opening explorer use tests/*-fixture.json, nothing leaves the machine.
 * --text 200: large text (text-size-adjust), --perf: load and script time with a 4x slower CPU (numbers only, no pass / fail).
 * Offline use and installing are covered by test-pwa.js. Exit code 1 when a check fails.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright')); }
const GAME = path.resolve(process.env.GAME || path.resolve(__dirname, '..'));
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; }, has = (n) => process.argv.includes(n);
const [W, H] = arg('--size', '360x640').split('x').map(Number), ONLY = arg('--only', '').split(',').filter(Boolean), JOBS = +arg('--jobs', 2), SHOTS = arg('--shots', ''), TEXT = arg('--text', '');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LAND = W > H, PHONE = W <= 700 && !LAND, BAR = W <= 700; // PHONE = the one bottom bar (#gBar), BAR = the trainers' bar (also on a small phone on its side)
const fx = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, '../tests', n + '-fixture.json'), 'utf8'));
const FX = { cc: fx('chesscom'), li: fx('lichess'), ex: fx('explorer') };
const PGN = '[White "me"]\n[Black "you"]\n[Result "0-1"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1';
let pass = 0; const failures = [];
let BASE = '', browser = null;

async function open(name, url, o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block', acceptDownloads: true,
    colorScheme: has('--light') ? 'light' : 'dark', reducedMotion: has('--reduced') ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(({ coach, ls, light, text }) => {
    try {
      if (!localStorage.__t) {
        localStorage.__t = '1';
        if (coach) localStorage.setItem('chessCoach', JSON.stringify({ setup: true, off: false, voice: 'en', cap: 'en', muted: true, volume: 0 }));
        if (light) localStorage.setItem('chessTheme', 'light');
        for (const k in ls) localStorage.setItem(k, ls[k]);
      }
      if (text) addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = `html{-webkit-text-size-adjust:${text}% !important;text-size-adjust:${text}% !important}`; document.head.append(s); });
    } catch (e) { /* no storage */ }
  }, { coach: o.coach !== false, ls: o.ls || {}, light: has('--light'), text: TEXT });
  const J = (r, b, ndjson) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': ndjson ? 'application/x-ndjson' : 'application/json' }, body: ndjson ? b.map((x) => JSON.stringify(x)).join('\n') + '\n' : JSON.stringify(b) });
  await ctx.route((u) => !u.href.startsWith(BASE) && /^https?:/.test(u.href), (r) => {
    const u = r.request().url();
    if (/api\.chess\.com.*\/games\/archives/.test(u)) return J(r, FX.cc.archives);
    if (/api\.chess\.com.*\/games\/\d+/.test(u)) return J(r, FX.cc.month);
    if (/api\.chess\.com.*\/stats/.test(u)) return J(r, FX.cc.stats);
    if (/api\.chess\.com\/pub\/player/.test(u)) return J(r, FX.cc.profile);
    if (/lichess\.org\/api\/games\/user/.test(u)) return J(r, FX.li.games, true);
    if (/lichess\.org\/api\/user/.test(u)) return J(r, FX.li.profile);
    if (/explorer\.lichess/.test(u)) return J(r, FX.ex);
    return r.abort();
  });
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errs.push(m.text()); });
  p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(BASE) && !/audio|favicon|precache/.test(r.url())) errs.push('http ' + r.status() + ' ' + r.url()); });
  p.on('dialog', (d) => d.accept().catch(() => {}));
  let n = 0;
  const T = {
    p, ctx, errs,
    ok(what, cond, more) {
      if (cond) pass++; else failures.push(name + ': ' + what + (more != null ? ' [' + JSON.stringify(more) + ']' : ''));
      console.log((cond ? 'PASS ' : 'FAIL ') + name + ': ' + what + (cond || more == null ? '' : ' ' + JSON.stringify(more)));
    },
    async go(u) { await p.goto(BASE + u); await p.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {}); await sleep(250); },
    async shot(t) { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}-${++n}-${t}-${W}x${H}.png`) }); },
    // thumb tap: scroll the element in if it is off screen, then touch its middle; something else on top of it = failure
    async tap(sel, wait) {
      const loc = p.locator(sel).filter({ visible: true }).first(); await loc.waitFor({ timeout: 8000 });
      const at = await loc.evaluate((e) => {
        const lab = (e.labels && e.labels[0]) || e.closest('label');
        const f = () => {
          const b = e.getBoundingClientRect(), r = b.width < 4 && lab ? lab.getBoundingClientRect() : b, x = r.left + r.width / 2, y = r.top + r.height / 2, q = document.elementFromPoint(x, y), on = (t) => !!t && (t === e || e.contains(t) || !!(lab && lab.contains(t))), d = Math.min(12, r.height / 2 - 2); // a finger is wide: not on the edge of the bar
          return { x, y, ok: on(q) && (r.height < 30 || r.width < 30 || (on(document.elementFromPoint(x, y - d)) && on(document.elementFromPoint(x, y + d)))), mid: on(q), by: q && (q.id || String(q.className)) };
        };
        let a = f(); if (!a.ok) { e.scrollIntoView({ block: 'center', inline: 'center' }); a = f(); } return a;
      });
      if (!at.mid) T.ok('can touch ' + sel, false, 'covered by ' + at.by);
      await p.touchscreen.tap(at.x, at.y); await sleep(wait || 250);
    },
    see: (sel) => p.locator(sel).filter({ visible: true }).count().then((c) => c > 0),
    async until(fn, ms, a) { const end = Date.now() + (ms || 8000); for (;;) { const v = await p.evaluate(fn, a).catch(() => null); if (v) return v; if (Date.now() > end) return null; await sleep(100); } },
    async back() { await p.evaluate(() => history.back()); await sleep(450); },
    ready: () => T.until(() => document.getElementById('board') && typeof moves !== 'undefined' && document.getElementById('board').children.length === 64, 10000),
    file: () => p.url().split('/').pop(),
    // squares: main board (engine index 0..63, may be flipped) and the trainers' boards (data-sq)
    sq: (s) => p.evaluate((q) => {
      const i = (8 - +q[1]) * 8 + q.charCodeAt(0) - 97, d = document.querySelector('.pz-board,.op-board,.eg-board,.mk-board');
      const e = d ? d.querySelector(`[data-sq="${i}"]`) : document.getElementById('board').children[flipped ? 63 - i : i], r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];
    }, s),
    async mv(m) { await T.until(() => document.querySelector('.pz-board,.op-board,.eg-board,.mk-board') || (typeof moves !== 'undefined' && document.getElementById('board').children.length === 64)); for (const s of [m.slice(0, 2), m.slice(2, 4)]) { await p.touchscreen.tap(...await T.sq(s)); await sleep(110); } },
    async drag(m, lift, mid) { // lift: the main board shows the piece 48 px above the finger
      const a = await T.sq(m.slice(0, 2)), b = await T.sq(m.slice(2, 4)), c = await ctx.newCDPSession(p), P = (x, y) => [{ x, y, id: 1 }];
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: P(...a) });
      for (let i = 1; i <= 8; i++) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: P(a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] + (lift || 0) - a[1]) * i / 8) }); await sleep(16); }
      if (mid) await mid();
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await c.detach(); await sleep(150);
    },
    st: () => p.evaluate(() => ({ n: moves.length, last: sans[sans.length - 1], over: !!over, y: scrollY })),
    idle: () => T.until(() => !thinking, 15000),
    opts: () => T.tap(PHONE ? '#gbOpt' : '#ctlMore, #abMenu'),
    act: async (id) => { await T.opts(); await T.tap(PHONE ? `#modal [data-b="${id}"]` : '#' + id); },
    async type(sel, text) { // with the on-screen keyboard open (about 45 % of the height goes)
      await T.tap(sel); await p.setViewportSize({ width: W, height: Math.round(H * .55) }); await sleep(150);
      T.ok('field stays visible over the keyboard', await p.evaluate(() => { const e = document.activeElement; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [18, r.height / 2, r.height - 18].some((y) => document.elementFromPoint(r.left + r.width / 2, r.top + y) === e); }));
      await p.locator(sel).first().fill(text); await p.setViewportSize({ width: W, height: H }); await sleep(150);
    },
  };
  await T.go(url); return T;
}

const bot = (fen) => `game.html?new=bot&bot=sam&color=w&tc=none${fen ? '&fen=' + encodeURIComponent(fen) : ''}`;

const FLOWS = {
  async home() { // the next step of a new player, the daily goal, then the lists on Practice
    const T = await open('home', 'index.html'); await T.shot('new'); T.ok('one next step', await T.p.locator('.nx').count() === 1); await T.tap('#nxGo', 900); T.ok('the button starts a game', await T.ready() && T.file().startsWith('game.html')); await T.mv('e2e4'); await T.idle();
    await T.go('index.html'); T.ok('then the game can be continued', await T.p.getAttribute('#nextStep', 'data-step') === 'resume'); await T.tap('#nxGo', 900); T.ok('and it is still there', await T.ready() && (await T.st()).n >= 1);
    await T.go('index.html'); await T.tap('#dgGear'); await T.type('#dgTp', '5'); await T.tap('#dgSave'); await T.p.reload(); await sleep(400); await T.tap('#dgGear'); T.ok('daily goal is kept', await T.p.inputValue('#dgTp') === '5');
    for (const h of ['history.html', 'puzzles.html', 'play.html']) { await T.go('index.html'); await T.tap(`.dg-ring a[href="${h}"]`, 700); T.ok('goal ring opens ' + h, T.file().startsWith(h)); }
    await T.go('index.html'); await T.tap('#tabbar [data-s=practice]', 700); T.ok('Practice tab', T.file().startsWith('practice.html')); await T.tap('#prThemes summary', 700); await T.shot('practice'); await T.tap('#prChips a[href$="=fork"]', 900); T.ok('a theme opens its puzzles', T.file() === 'puzzles.html?tag=fork' && await T.see('#pzBoard'));
    await T.back(); T.ok('Back returns to Practice', T.file().startsWith('practice.html')); await T.tap('a[href="mistakes.html"]', 700); T.ok('My mistakes opens', T.file() === 'mistakes.html'); await T.tap('.uihead a', 700); T.ok('its back button leads to Practice', T.file().startsWith('practice.html')); return T;
  },
  async pages() { // every page: width, target size, errors
    const T = await open('pages', 'index.html', { ls: await analysed() });
    for (const f of ['index', 'play', 'two-player', 'clock', 'practice', 'puzzles', 'openings', 'endgames', 'learn', 'history', 'mistakes', 'insights', 'import', 'analyze', 'settings', 'about', 'game', '404', 'offline']) {
      T.errs.length = 0; await T.go(f + '.html');
      const a = await T.p.evaluate(() => {
        const vis = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && +c.opacity > 0; }, bad = [];
        const root = [...document.querySelectorAll('#modal,.tr-scrim,.au-layer')].filter(vis).pop() || document;
        for (const e of root.querySelectorAll('a[href],button,select,textarea,input:not([type=radio]):not([type=checkbox]):not([type=file]),[role=button],[role=switch]:not(input),[role=radio]')) {
          if (!vis(e) || e.closest('#board,.pz-board,#moves') || (e.tagName === 'A' && getComputedStyle(e).display === 'inline')) continue;
          e.scrollIntoView({ block: 'center', inline: 'nearest' }); const r = e.getBoundingClientRect(); if (r.width > 43 && r.height > 43) continue;
          const x = r.left + r.width / 2, y = r.top + r.height / 2, hit = (i, j) => { const q = document.elementFromPoint(i, j); return q && (q === e || e.contains(q)); };
          if ((r.width > 43 || (hit(x - 20, y) && hit(x + 20, y))) && (r.height > 43 || (hit(x, y - 20) && hit(x, y + 20)))) continue;
          bad.push((e.id || String(e.className) || e.tagName) + ' "' + e.textContent.trim().slice(0, 16) + '" ' + Math.round(r.width) + 'x' + Math.round(r.height));
        }
        scrollTo(0, 0); return { over: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth, bad };
      });
      T.ok(f + ' does not scroll sideways', a.over <= 1, a.over);
      T.ok(f + ' targets are at least 44 px', !a.bad.length, a.bad.slice(0, 8));
      T.ok(f + ' has no console errors', !T.errs.length, T.errs.slice(0, 3)); await T.shot(f);
    }
    return T;
  },
  async play() {
    const T = await open('play', 'play.html');
    await T.tap('#bkTc'); T.ok('time list opens', !(await T.see('#goBtn'))); await T.back(); T.ok('Back closes the time list', T.file() === 'play.html' && await T.see('#goBtn'));
    const pers = await T.p.evaluate(() => PERSONAS.map((x) => x.id)); T.ok('lists bots and personalities', await T.p.locator('input[name=bkbot]').count() >= 10 + pers.length);
    for (const [i, id] of pers.entries()) {
      await T.tap(`input[name=bkbot][value="${id}"]`); await T.tap(`input[name=bkcol][value="${'wrb'[i % 3]}"]`); await T.tap('#goBtn', 400); await T.ready();
      const white = !(await T.p.evaluate(() => flipped)); await T.idle(); if (white) await T.mv('e2e4');
      T.ok(`${id} plays, you are ${{ w: 'White', r: 'random', b: 'Black' }['wrb'[i % 3]]}`, await T.until((n) => !thinking && moves.length >= n, 15000, white ? 2 : 1), await T.st()); if (!i) await T.shot('persona'); await T.go('play.html');
    }
    return T;
  },
  async game() {
    const T = await open('game', 'play.html');
    for (const f of ['two-player', 'clock', 'play']) { // the Start button is on the screen as soon as the page shows, also while the page fades in
      await T.p.goto(BASE + f + '.html', { waitUntil: 'load' }); T.ok(f + ': Start is on the screen at once', await T.p.evaluate(() => { document.documentElement.classList.add('mo-in'); const r = document.querySelector('.ckfoot .ckgo').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
    }
    await T.tap('#goBtn', 400); T.ok('Play opens the game', await T.ready());
    await T.mv('e2e4'); await T.idle(); T.ok('tap move', (await T.st()).n === 2);
    await T.drag('d2d4', 48, () => T.shot('drag')); await T.idle(); const s = await T.st(); T.ok('drag move, page stays still', s.n >= 3 && s.y === 0, s);
    const c = await T.sq('h5'), z0 = await T.p.evaluate(() => visualViewport.scale); await T.p.touchscreen.tap(...c); await T.p.touchscreen.tap(...c); await sleep(300); T.ok('double tap does not zoom', await T.p.evaluate(() => visualViewport.scale) === z0);
    await T.p.reload(); await sleep(900); await T.idle(); T.ok('survives a reload', (await T.st()).n >= s.n, await T.st());
    await T.p.setViewportSize({ width: H, height: W }); await sleep(400); const b = await T.p.evaluate(() => { const r = document.getElementById('board').getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom].map(Math.round); });
    T.ok('board fits after turning the phone', b.every((x) => x >= -1), b); await T.shot('turned'); await T.p.setViewportSize({ width: W, height: H }); await sleep(400);
    await T.p.evaluate(() => { for (const v of [true, false]) { Object.defineProperty(document, 'hidden', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); } }); T.ok('game continues after leaving the app', !(await T.st()).over);
    const n = (await T.st()).n; await T.tap(PHONE ? '#gbMain' : '#undoBtn', 500); T.ok('takeback', (await T.st()).n < n);
    if (PHONE) await T.act('hintBtn'); else await T.tap('#hintBtn'); await sleep(600); await T.shot('hint');
    await T.opts(); await T.shot('options'); await T.back(); T.ok('Back closes the options, not the game', T.file().startsWith('game.html') && !(await T.see('#modal')) && !(await T.p.evaluate(() => document.body.classList.contains('menu-open'))));
    await T.act('resignBtn'); await T.tap('#modal button.danger', 1500); T.ok('resign ends the game', (await T.st()).over); await T.shot('over');
    await T.tap('#modal button:has-text("Rematch")', 1200); T.ok('rematch starts', !(await T.st()).over); return T;
  },
  async special() {
    const T = await open('special', bot('8/P6k/8/8/8/8/7K/8 w - - 0 1')), first = () => T.p.evaluate(() => sans[0]);
    await T.mv('a7a8'); T.ok('promotion picker stays open', await T.see('#promo')); await T.shot('promotion'); await T.tap('#promoChoices img[alt*=night]'); T.ok('promotes to the chosen piece', /^a8=N/.test(await first()), await first());
    await T.go(bot('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1')); await T.drag('e1g1', 48); T.ok('castles by drag', await first() === 'O-O', await first());
    await T.go(bot('4k3/8/8/3pP3/8/8/8/4K2R w - d6 0 1')); await T.mv('e5d6'); T.ok('en passant', await first() === 'exd6', await first()); await T.idle();
    await T.act('drawBtn'); await sleep(400); await T.shot('draw'); T.ok('draw offer gets an answer', await T.p.evaluate(() => !!over || document.getElementById('toast').textContent.length > 0 || document.getElementById('modal').style.display === 'flex'));
    await T.go(bot('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1')); await T.mv('a1a8'); await sleep(1800); T.ok('checkmate ends the game', (await T.st()).over && await T.see('#modal')); await T.shot('mate');
    await T.back(); T.ok('Back shows the final board', !(await T.see('#modal')) && T.file().startsWith('game.html')); return T;
  },
  async friend() {
    const T = await open('friend', 'two-player.html'); await T.tap('#cknew'); await T.back(); T.ok('Back leaves the time editor', await T.see('#ckstart') && T.file() === 'two-player.html');
    await T.tap('text="3 min | 2 sec"'); await T.tap('#ckstart', 400); await T.ready(); await T.mv('e2e4'); await T.mv('e7e5'); await T.drag('g1f3', 48); T.ok('both sides move', (await T.st()).n === 3);
    await T.p.reload(); await sleep(700); T.ok('moves and clocks survive a reload', await T.p.evaluate(() => moves.length === 3 && clk.w < 186000 && clk.w > 1000));
    await T.p.evaluate(() => { clk.w = clk.b = 300; }); T.ok('time runs out', await T.until(() => !!over, 4000)); await sleep(900); await T.shot('flag'); return T;
  },
  async clock() {
    const T = await open('clock', 'clock.html');
    await T.tap('#cknew'); await T.type('.cktime input >> nth=1', '7'); await T.tap('#cksave', 400); await T.tap('text=/^1 min$/'); await T.tap('#ckstart', 500);
    const half = async (p) => { const b = await T.p.locator(`.ckhalf[data-p="${p}"] .ckpad`).boundingBox(); await T.p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await sleep(350); };
    const st = () => T.p.evaluate(() => [...document.querySelectorAll('.ckmoves')].map((e) => +e.textContent.replace(/\D/g, '')).join());
    await half(1); await half(0); await half(1); T.ok('both halves switch the clock', await st() !== '0,0', await st()); await T.shot('run');
    await T.tap('[data-ck=pause]'); T.ok('pauses', await T.see('[data-ck=pause][aria-label=Resume]')); await T.tap('[data-ck=reset]'); await T.tap('[data-yes]'); T.ok('resets', await st() === '0,0', await st());
    await half(1); await T.back(); T.ok('Back pauses a running clock first', await T.see('#ckclock.paused')); await T.back(); T.ok('then returns to the list', await T.see('#ckstart')); return T;
  },
  async puzzles() {
    const T = await open('puzzles', 'puzzles.html', { ls: { chessMissedTactics: JSON.stringify([{ fen: '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', best: 'a1a8' }]) } }), all = JSON.parse(fs.readFileSync(path.join(GAME, 'puzzles-data.json'), 'utf8')).puzzles;
    const done = (ms) => T.until(() => { const e = document.getElementById('pzDone'); return e && !e.hidden; }, ms || 5000);
    const solve = async (how) => { const id = await T.p.evaluate(() => JSON.parse(localStorage.chessPuzzlesV1).cur), z = all.find((x) => x.id === id); for (let i = 0; i < z.moves.length; i += 2) { await T[how](z.moves[i]); await sleep(1200); } };
    await T.shot('start'); await solve('mv'); T.ok('solve by tapping', await done()); await T.shot('solved'); await T.go('puzzles.html');
    await solve('drag'); T.ok('solve by dragging', await done()); T.ok('page stays still', await T.p.evaluate(() => scrollY) === 0); await T.tap('.tr-btn.why', 600); T.ok('explanation opens', await T.see('#pzWhy')); await T.shot('why');
    await T.back(); await T.back(); T.ok('Back closes the explanation', !(await T.see('#pzWhy')) && T.file() === 'puzzles.html'); await T.go('puzzles.html');
    await T.tap('#pzHint'); await T.tap('#pzOpt'); await T.tap('.pz-chip:has-text("Fork")', 600); T.ok('theme filter', /fork/i.test(await T.p.evaluate(() => JSON.parse(localStorage.chessPuzzlesV1).cur && document.body.textContent)));
    await T.tap('#pzSol'); T.ok('solution is shown', await done(14000)); await T.go('puzzles.html');
    await T.tap('#pzOpt'); T.ok('missed puzzles can be practised', await T.see('.pz-chip[data-v=mistakes]')); await T.tap('.pz-chip[data-v=mistakes]', 600); await T.mv('a1a8'); T.ok('a missed puzzle is solved', await done()); await T.go('puzzles.html'); await T.tap('#pzOpt'); await T.back(); T.ok('Back closes options', !(await T.see('.tr-scrim')) && T.file() === 'puzzles.html');
    await T.tap('#pzTabDaily'); await T.shot('daily'); await T.tap('#pzTabRush', 600); for (let i = 0; i < 6 && !(await T.see('#pzRExit')); i++) await T.tap('#pzSol', 1300); T.ok('rush ends after three strikes', await T.see('#pzRExit')); await T.shot('rush'); return T;
  },
  async openings() {
    const T = await open('openings', 'openings.html'); await T.tap('text=Italian Game', 400); await T.tap('a[href^="#learn/"]', 400); await T.tap(PHONE ? '#opBNext' : '.op-acts .btn:has-text("Forward")').catch(() => {}); await T.shot('learn');
    await T.go('openings.html#c/italian'); await T.tap('.btn:has-text("Practise all")', 900); await T.drag('e2e4'); await sleep(1200); T.ok('practise by dragging', await T.p.evaluate(() => !document.querySelector('#opBoard [data-sq="52"] img') && scrollY === 0)); await T.shot('practise');
    await T.back(); T.ok('Back returns to the course', /#c\//.test(T.p.url()), T.file()); await T.go('openings.html'); await T.p.reload(); await sleep(400); await T.tap('#opAddH', 400);
    for (const m of ['e2e4', 'c7c5', 'g1f3']) await T.mv(m); await T.type('#opEdN', 'My line'); await T.tap(PHONE ? '#opBSave' : '#opSave', 500); T.ok('own line saved', await T.see('text=My line')); await T.shot('own');
    await T.tap('.op-more'); await T.tap('[data-tr=del]'); await T.tap('[data-tr=del]', 400); T.ok('own line deleted', !(await T.see('text=My line'))); return T;
  },
  async endgames() {
    const T = await open('endgames', 'endgames.html'); if (PHONE) T.ok('Practice section is highlighted', await T.see('#tabbar .tab.cur[data-s=practice]')); await T.tap('text=Two-rook ladder', 500); await T.shot('explain'); if (await T.see('[data-tr=ok]')) await T.tap('[data-tr=ok]', 400); // phones on their side show the text beside the board
    const hint = PHONE ? '#egBar button:has-text("Hint")' : '.eg-acts button:has-text("Hint")', over = () => T.see('.tr-res');
    for (let i = 0; i < 24 && !(await over()); i++) { // follow the engine's hints until mate
      const m = await T.until(() => {
        if (document.querySelector('.tr-res')) return 'end'; const l = document.querySelector('#egArrows line'), g = document.querySelector('#egArrows polygon'), f = (x, y) => 'abcdefgh'[Math.floor(x / 10)] + (8 - Math.floor(y / 10));
        if (!l) { const b = [...document.querySelectorAll('#egBar button, .eg-acts button')].find((x) => /hint/i.test(x.textContent) && x.getClientRects().length); if (b && !b.disabled) b.click(); return null; }
        const tip = g.getAttribute('points').split(' ')[0].split(',').map(Number); return f(+l.getAttribute('x1'), +l.getAttribute('y1')) + f(tip[0], tip[1]);
      }, 12000);
      if (m === 'end') break; if (!m) { T.ok('hint shows a move', false); break; } await T.mv(m); await sleep(700);
    }
    T.ok('hint button is there', await over() || await T.see(hint)); T.ok('drill can be finished', await T.until(() => document.querySelector('.tr-res'), 4000)); await T.shot('result');
    await T.go('about.html'); await T.go('endgames.html#kqk'); if (BAR) { await T.back(); T.ok('Back closes the explanation', !(await T.see('.tr-scrim'))); } await T.back(); T.ok('then returns to the list', await T.see('text=Two-rook ladder')); return T;
  },
  async lessons() {
    const T = await open('lessons', 'learn.html'); await T.shot('home'); await T.go('learn.html?lesson=fork'); await T.shot('lesson'); const N = BAR ? '#lpBNext' : 'button:has-text("Skip step"):not(:disabled), #lpNext:not(:disabled)', run = () => T.p.evaluate(() => document.body.classList.contains('lesson-run'));
    let i = 0; for (; i < 40 && await run() && !(await T.see('.tr-res, .lp-done')); i++) await T.tap(N, 450); T.ok('lesson runs to the end', i > 2 && i < 40, i); await sleep(500); await T.shot('done');
    await T.go('learn.html'); await T.tap('#lpPlace', 900); T.ok('level test starts', await run()); await T.shot('level'); if (PHONE) { await T.tap('#lpOpt'); await T.back(); T.ok('Back closes the options', await run() && !(await T.see('.tr-scrim'))); }
    await T.back(); T.ok('Back leaves the lesson for the list', T.file().startsWith('learn.html') && !(await run())); return T;
  },
  async coach() {
    const T = await open('coach', 'learn.html', { coach: false }); T.ok('first visit asks for a coach', await T.see('#cmodal .cc')); await T.shot('first'); await T.tap('#cmodal .cc >> nth=1'); await T.tap('#cmDone', 400); T.ok('picker closes', !(await T.see('#cmodal.open')));
    await T.go('coach.html'); T.ok('the old coach page opens the Coach part of Settings', T.file() === 'settings.html#coach', T.file()); const saved = () => T.p.evaluate(() => localStorage.chessCoach); let prev = await saved();
    for (const i of [0, 2, 3, 1]) { await T.tap(`.cc-name >> nth=${i}`); const s = await saved(); T.ok('coach ' + (i + 1) + ' can be chosen', s !== prev); prev = s; }
    for (const id of ['cmMute', 'cmCap']) { const f = (x) => { const e = document.getElementById(x); return e.checked + e.getAttribute('aria-checked') + e.value; }, a = await T.p.evaluate(f, id); await T.tap('#' + id); T.ok(id + ' switches', await T.p.evaluate(f, id) !== a); }
    for (const c of ['more', 'mistakes', 'none']) { await T.tap(`#cmodal .lv[data-lv=${c}]`); T.ok('Coach comments: ' + c + ' can be chosen', JSON.parse(await saved()).comments === c); }
    await T.shot('page'); await T.go(bot('')); T.ok('game works with the coach comments off', await T.see('#board'));
    await T.p.evaluate(() => { const c = JSON.parse(localStorage.chessCoach); Object.assign(c, { cap: 'ur', voice: 'ur' }); localStorage.chessCoach = JSON.stringify(c); });
    await T.go('learn.html?lesson=fork'); T.ok('saved Urdu settings fall back to English', !/[\u0600-\u06ff]/.test(await T.p.evaluate(() => document.body.innerText))); return T;
  },
  async analysis() {
    const T = await open('analysis', 'analyze.html'), P = T.p; await T.shot('hub'); await T.tap('text=Set up position', 500); await T.shot('setup'); await T.tap('.se-pal .se-p >> nth=1');
    const e4 = await P.evaluate(() => { const r = document.querySelector('.se-board').getBoundingClientRect(); return [r.x + r.width * 4.5 / 8, r.y + r.height * 4.5 / 8]; }); await P.touchscreen.tap(...e4); await sleep(200);
    T.ok('a piece can be placed', await P.evaluate(() => /Q/.test(edFen().split('/')[4])), await P.evaluate(() => edFen())); await T.back(); await T.back(); T.ok('Back leaves the editor', !(await T.see('#setupEd')));
    await T.go('analyze.html'); await T.tap('text=Paste PGN or FEN', 400); await T.type('#modal textarea', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6'); await T.tap('text=Analyze this', 1500); T.ok('PGN loads', (await T.st()).n === 6);
    await T.mv('b5a4'); T.ok('moves can be tried', await P.evaluate(() => moves.length === 7 || !!explore)); await sleep(600);
    if (PHONE) { await T.tap('#gbExp', 900); T.ok('explorer lists master moves', await T.see('.ax-row')); await T.shot('explorer'); await T.tap('.ax-x'); T.ok('explorer closes', !(await T.see('.ax-row'))); }
    await P.reload(); await sleep(900); T.ok('the analysis is offered again after a reload', await T.see('text=/continue/i')); return T;
  },
  async import() {
    const T = await open('import', 'import.html');
    for (const [site, user] of [['chess.com', 'hikaru'], ['lichess', 'DrNykterstein']]) {
      await T.go('import.html'); if (site === 'lichess') { await T.tap('[data-act=another]'); await T.tap('[data-site^=li]'); } await T.type('#impUser', user); await T.tap('#impGo', 1500);
      const n = await T.until(() => document.querySelectorAll('#impList .gr-main').length, 6000); T.ok(site + ' games are listed', n > 1, n); await T.shot(site);
    }
    const ls = await analysed(T); T.ok('pasted game is analysed', await T.see('#modal') && Object.keys(ls).length > 2); await T.shot('summary');
    await T.back(); T.ok('Back closes the summary', !(await T.see('#modal')) && T.file().startsWith('game.html'));
    if (PHONE) {
      for (let i = 0; i < 7; i++) await T.tap('#gbFwd', 150); await T.shot('review'); await T.opts(); await T.tap('[data-o=share]', 1800); T.ok('share card is made', await T.until(() => document.querySelector('.sc-prev img'), 8000)); await T.shot('share');
      await T.back(); T.ok('Back closes the share card', !(await T.see('.sc-card')));
    }
    return T;
  },
  async games() {
    const T = await open('games', 'history.html', { ls: await analysed() }); await T.tap('[data-gr=menu]'); await T.shot('menu'); await T.back(); T.ok('Back closes the row menu', !(await T.see('#grSheet'))); await T.tap('.gr-main', 1500); T.ok('a game opens for review', T.file().startsWith('game.html'), T.file());
    await T.go('mistakes.html'); await T.tap('#mkStart', 600); const B = BAR ? '#mkBar button' : '.mk-acts button'; await T.tap(B + ':has-text("Hint")'); await T.tap(B + ':has-text("Solution")', 2500); T.ok('a mistake shows its solution', await T.see('.tr-res')); await T.shot('mistake');
    await T.tap('[data-tr=next]', 500); T.ok('next position', /Position 2/.test(await T.p.getAttribute('.mk-prog', 'aria-label'))); await T.back(); T.ok('Back returns to the mistakes page', await T.see('#mkStart'));
    await T.go('insights.html'); T.ok('insights page works', !T.errs.length); await T.go('history.html'); await T.tap('[data-gr=menu]'); await T.tap('.uirow:has-text("Delete")', 600); T.ok('a game can be deleted', !(await T.see('.gr-main'))); return T;
  },
  async settings() {
    const T = await open('settings', 'settings.html'), P = T.p;
    for (const m of ['light', 'system', 'dark']) { await T.tap(`#appearance [data-m=${m}]`); T.ok('appearance ' + m, await P.evaluate((x) => document.querySelector(`[data-m=${x}]`).getAttribute('aria-checked') === 'true', m)); if (m === 'light') await T.shot('light'); }
    for (const b of await P.evaluate(() => [...document.querySelectorAll('#themes .bpw')].map((e) => e.dataset.t))) { await T.tap(`.bpw[data-t=${b}]`, 120); T.ok('board colours ' + b, await P.evaluate((x) => JSON.parse(localStorage.chessSettings).theme === x, b)); }
    const sw = await P.evaluate(() => [...document.querySelectorAll('input[data-k]')].map((e) => [e.dataset.k, e.checked])); for (const [k] of sw) await T.tap(`label:has(input[data-k=${k}])`, 120); await T.tap('label:has(#sfxOn)'); await P.reload(); await sleep(500);
    T.ok('every switch is kept after a reload', await P.evaluate((s) => s.every(([k, v]) => document.querySelector(`input[data-k=${k}]`).checked === !v) && !document.querySelector('#sfxOn').checked, sw));
    const [dl] = await Promise.all([P.waitForEvent('download'), T.tap('#export')]), f = await dl.path(); T.ok('backup downloads', fs.statSync(f).size > 50);
    await T.tap('#appearance [data-m=light]'); const [ch] = await Promise.all([P.waitForEvent('filechooser'), T.tap('#importBtn')]); await ch.setFiles({ name: 'b.json', mimeType: 'application/json', buffer: fs.readFileSync(f) }); await sleep(1800);
    T.ok('backup restores', await P.evaluate(() => localStorage.chessTheme !== 'light')); await T.shot('restored'); await T.go(bot('')); await T.mv('e2e4'); T.ok('a game works with every switch flipped', (await T.st()).n >= 1); await T.shot('simple'); await T.go('about.html'); await T.shot('about'); return T;
  },
  async premove() { // the bot is slowed down so there is time for a finger
    const T = await open('premove', bot('')), P = T.p, slow = () => P.evaluate(() => { const a = ask; ask = (o) => a(o).then((d) => new Promise((r) => setTimeout(() => r(d), 2500))); }), set = () => P.evaluate(() => (thinking && premove ? premove.from + '-' + premove.to : ''));
    await slow(); await T.mv('e2e4'); await T.mv('d2d3'); T.ok('a tapped move waits for the bot', await set() === '51-43', await set());
    T.ok('the title says so and is not cut', await P.evaluate(() => { const e = document.getElementById('abTitle'); return !e || !e.offsetWidth || (/next move is set/.test(e.textContent) && e.scrollWidth <= e.clientWidth + 1); }));
    T.ok('and is played after its move', await T.until(() => sans.length >= 3 && sans[2] === 'd3', 9000), await T.st()); await T.idle();
    await T.mv('g1f3'); await T.drag('c1e3', 48); T.ok('a dragged move waits too', await set() === '58-44', await set()); await P.touchscreen.tap(...await T.sq('h5')); await sleep(150); T.ok('a tap on an empty square takes it back', await set() === ''); return T;
  },
  async fit() { // nothing cut off, covered or in the wrong place (each one was)
    const T = await open('fit', 'practice.html', { ls: await analysed() }), P = T.p, narrow = LAND && W <= 1000 && H <= 520;
    const cut = (sel) => P.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.getClientRects().length && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3)).map((e) => e.textContent.trim().slice(0, 24)), sel);
    const inView = (sel) => P.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.getClientRects().length).every((e) => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }), sel);
    const boardFree = () => P.evaluate(() => { const b = document.querySelector('.pz-board,.op-board,.eg-board,.mk-board'); return [...b.querySelectorAll('[data-sq]')].filter((e) => { const r = e.getBoundingClientRect(), q = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !q || !b.contains(q); }).length; });
    await T.go('history.html'); T.ok('all four tabs are in view', W < 360 || await inView('.subnav .subt'));
    await T.go('endgames.html'); T.ok('drill names are whole', !(await cut('.uirow-t')).length, await cut('.uirow-t'));
    await T.tap('text=Queen mate', 500); if (await T.see('[data-tr=ok]')) await T.tap('[data-tr=ok]', 400); T.ok('drill: every square can be touched', await boardFree() === 0, await boardFree());
    await T.go('mistakes.html'); await T.tap('#mkStart', 600); T.ok('mistakes: every square can be touched', await boardFree() === 0, await boardFree()); T.ok('mistakes: the players are named once', !/vs .* vs /.test(await P.evaluate(() => document.querySelector('.mk-side').textContent)));
    await T.go('openings.html'); await T.tap('#opAddH', 400); T.ok('own line: every square can be touched', await boardFree() === 0, await boardFree());
    for (const m of ['e2e4', 'c7c5']) await T.mv(m); await P.fill('#opEdN', 'My line'); await T.tap('#opBSave, #opSave', 500); await T.tap('.op-more'); await T.tap('[data-tr=edit]', 300); T.ok('own line: Save and Cancel are 44 px', await P.evaluate(() => [...document.querySelectorAll('#opMetaF button')].every((e) => e.offsetHeight >= 44)));
    await P.fill('#opMetaN', 'My other line'); await T.tap('#opMetaF button[type=submit]', 500); T.ok('own line can be renamed', await T.see('text=My other line'));
    await T.go('puzzles.html'); if (narrow) T.ok('puzzles: the links stay above the tabs', await P.evaluate(() => { const a = [...document.querySelectorAll('.pz-links a')].map((e) => e.getBoundingClientRect()), t = document.getElementById('pzTabDaily').getBoundingClientRect(); return a.every((r) => r.right <= innerWidth && (r.top + r.height / 2) < t.top); }));
    await T.tap('#pzOpt'); T.ok('puzzles: difficulty names are whole', !(await cut('.tr-seg')).length, await cut('.tr-seg'));
    await T.go('play.html'); T.ok('play: nothing is wider than the screen', await inView('#goBtn, .bkseg, .bkrow')); T.ok('play: Simple mode is in the list, not over it', await P.evaluate(() => !document.querySelector('.ckfoot .bksimple') && !!document.querySelector('.cklist .bksimple'))); T.ok('play: the chosen bot shows its whole text', !(await cut('.bkrow.on small')).length);
    await T.go('game.html?new=two&variant=fog&tc=none'); await T.until(() => { const m = document.getElementById('modal'); return m && m.offsetHeight > 0; }, 5000); T.ok('rules sheet opens at its title', await P.evaluate(() => { const c = document.querySelector('#modal .mcard'); return !!c && c.offsetHeight > 0 && c.scrollTop === 0; })); await T.shot('rules');
    if (H >= 500) T.ok('its button is in view', await P.evaluate(() => { const b = [...document.querySelectorAll('#modal .mbtns button')].filter((e) => e.offsetHeight).pop(), r = b.getBoundingClientRect(), q = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return b.contains(q); }));
    await T.go('settings.html'); T.ok('settings: offline coach voices are offered', await T.until(() => { const e = document.getElementById('voiceSec'); return e && e.offsetHeight > 0 && document.querySelectorAll('#vCoach option').length > 0; }, 5000)); await T.go('about.html'); T.ok('about: app version is filled in', await P.evaluate(() => typeof PWA === 'object'));
    await T.go('learn.html'); T.ok('learn: the six buttons do not run into each other', await P.evaluate(() => { const b = [...document.querySelectorAll('.cb-tools .cbb')].filter((e) => e.offsetWidth).map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); }); return b.length === 6 && b.every((r, i) => !i || r.left >= b[i - 1].right); })); T.ok('learn: Free play is on the screen', await inView('.lp-head button, .lp-head a'));
    await T.go('analyze.html'); T.ok('analysis: no ring around the start list', await P.evaluate(() => !document.activeElement.matches('.ah-card'))); await T.tap('[data-h=new]', 400);
    if (narrow) { await T.until(() => document.querySelector('#anaBox .aline'), 15000); T.ok('analysis on its side: the best move is in view', await P.evaluate(() => { const r = document.querySelector('#anaBox .aline').getBoundingClientRect(); return r.top > 0 && r.bottom <= innerHeight; })); T.ok('analysis: no Resign or Draw', !(await T.see('#resignBtn')) && !(await T.see('#drawBtn'))); }
    return T;
  },
  async ownreview() { // a finished bot game, reviewed and opened again from My Games
    const T = await open('ownreview', bot('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1')), P = T.p; await P.evaluate(() => localStorage.setItem('chessReviewDepth', 'quick')); await T.mv('a1b1'); await T.idle(); await T.mv('b1b8'); await sleep(1500);
    if (!(await T.st()).over) { await T.act('resignBtn'); await T.tap('#modal button.danger', 1500); }
    await T.tap('#modal button:has-text("Review")'); T.ok('review opens the summary', await T.until(() => document.getElementById('modal').dataset.kind === 'summary', 60000)); await T.shot('summary');
    await T.go('history.html'); await T.tap('.gr-main', 900); await T.ready(); if (await T.see('#modal')) await T.back(); await sleep(300); await T.shot('again');
    if (!LAND) T.ok('the players keep their names', await P.evaluate(() => /You/.test(document.getElementById('botBar').textContent) && !/White|Black/.test(document.querySelector('#topBar .pname').textContent)), await P.evaluate(() => document.getElementById('topBar').textContent));
    T.ok('the picture to share names the players', await P.evaluate(() => { const d = rvShareData(); return [d.white, d.black].includes('You') && !/White|Black/.test(d.white + d.black); }));
    T.ok('its back button leads to My Games', await P.evaluate(() => /history\.html$/.test(document.getElementById('abBack').href)));
    T.ok('keyboard tips are not shown', await P.evaluate(() => [...document.querySelectorAll('.kbd')].every((e) => !e.offsetWidth)));
    if (LAND && H <= 700) T.ok('the board uses the height of the phone', await P.evaluate(() => { const r = document.getElementById('board').getBoundingClientRect(); return r.width >= Math.min(innerHeight - 24, innerWidth - 310) && r.bottom <= innerHeight + 1; }), await P.evaluate(() => document.getElementById('board').offsetWidth));
    if (PHONE && H <= 760) { await T.tap('#gbNext, #gBar button:has-text("Forward")', 400); T.ok('the words come before the graph', await P.evaluate(() => [...document.querySelectorAll('#revLine .rvbar, #revLine .rvg')].every((e) => !e.offsetHeight))); }
    return T;
  },
};

// one analysed game: paste a PGN, run the engine review, return the storage (made once, shared by the flows)
let made = null;
function analysed(T0) {
  if (made && !T0) return made;
  const run = (async () => {
    const T = T0 || await open('seed', 'import.html'); if (T0) await T.go('import.html'); await T.tap('#impTabPaste'); await T.type('#impPgn', PGN); await T.p.evaluate(() => localStorage.setItem('chessReviewDepth', 'quick')); await T.tap('#impPasteGo', 1200); // the review starts by itself; the depth is in Settings, Advanced
    await T.until(() => { const m = document.getElementById('modal'); return m && m.dataset.kind === 'summary'; }, 40000).then((v) => { if (!v) throw new Error('the analysis summary did not open'); }); await sleep(400);
    const ls = await T.p.evaluate(() => { const o = {}; for (const k of Object.keys(localStorage)) if (!/^__t$|chessCoach|chessTheme/.test(k)) o[k] = localStorage[k]; return o; });
    if (!T0) await T.ctx.close(); return ls;
  })();
  if (!T0) made = run; return run;
}

async function perf() { // 4x slower CPU, cold cache: first paint, load, script time and long tasks
  for (const f of ['index', 'play', 'game', 'puzzles', 'learn', 'analyze', 'openings', 'history', 'settings']) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block' }), p = await ctx.newPage(), c = await ctx.newCDPSession(p);
    await ctx.addInitScript(() => { localStorage.setItem('chessCoach', '{"setup":true,"muted":true}'); window.__lt = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => { window.__lt += Math.max(0, e.duration - 50); })).observe({ type: 'longtask', buffered: true }); });
    await c.send('Performance.enable'); await c.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await p.goto(BASE + f + '.html'); await sleep(2500);
    const m = Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    const t = await p.evaluate(() => { const n = performance.getEntriesByType('navigation')[0], r = performance.getEntriesByType('resource'); return { fcp: (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime | 0, load: n.loadEventEnd | 0, kb: r.reduce((a, x) => a + x.decodedBodySize, n.decodedBodySize) / 1024 | 0, files: r.length, block: window.__lt | 0 }; });
    console.log(`${f.padEnd(9)} first paint ${t.fcp} ms, loaded ${t.load} ms, script ${Math.round(m.ScriptDuration * 1000)} ms, layout ${Math.round((m.LayoutDuration + m.RecalcStyleDuration) * 1000)} ms, blocked ${t.block} ms, ${t.files} files, ${t.kb} KB unpacked`); await ctx.close();
  }
}

(async () => {
  if (has('--list')) { console.log(Object.keys(FLOWS).join(' ')); return; }
  const srv = cp.spawn('python3', ['-I', '-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], { cwd: GAME }); process.on('exit', () => { try { srv.kill(); } catch (e) { /* gone */ } });
  const port = await new Promise((res, rej) => { const on = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) res(+m[1]); }; srv.stdout.on('data', on); srv.stderr.on('data', on); setTimeout(() => rej(new Error('http.server did not start')), 8000); });
  BASE = `http://127.0.0.1:${port}/`;
  const exe = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((x) => fs.existsSync(x));
  browser = await chromium.launch({ executablePath: process.env.PW_BUNDLED_CHROMIUM ? undefined : exe, args: ['--no-sandbox', '--disable-gpu'] });
  if (has('--perf')) { await perf(); await browser.close(); process.exit(0); }
  const names = Object.keys(FLOWS).filter((k) => !ONLY.length || ONLY.includes(k)), t0 = Date.now();
  await Promise.all(Array.from({ length: JOBS }, async () => {
    for (let k; (k = names.shift());) {
      let T = null; const t = Date.now();
      try { T = await FLOWS[k](); T.ok('no console errors', !T.errs.length, T.errs.slice(0, 3)); } catch (e) {
        failures.push(k + ': stopped, ' + e.message.split('\n')[0]); console.log('FAIL ' + k + ': stopped, ' + e.message.split('\n').slice(0, 3).join(' ') + '\n' + (e.stack.split('\n').filter((l) => /test-mobile-flows/.test(l)).join('\n')));
      }
      if (T) await T.ctx.close(); console.log(`     ${k} took ${((Date.now() - t) / 1000).toFixed(1)} s`);
    }
  }));
  await browser.close();
  console.log(`\n${W}x${H}: ${pass} passed, ${failures.length} failed in ${Math.round((Date.now() - t0) / 1000)} s` + (failures.length ? '\n  ' + failures.join('\n  ') : ''));
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
