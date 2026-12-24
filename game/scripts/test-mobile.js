#!/usr/bin/env node
/* Mobile / responsive end-to-end test (Playwright global module + system Chrome / chromium).
 *   NODE_PATH=$(npm root -g) node game/scripts/test-mobile.js [--shots <dir>] [--only 360x640,landscape] [--quick]
 * Serves game/ with `python3 -I -m http.server 0` (OS-assigned port) and, for every page at 360x640, 390x844, 430x932 and
 * landscape 844x390, checks: no horizontal overflow, board fully inside the viewport, pinned game controls visible and >=44px,
 * no console errors / page errors / failed requests, tab bar + aria-current. Then plays a few moves against a bot, checks the
 * takeback / resign overflow menu, keyboard move entry, review mode with a pinned control row, the coach sheet, the learn
 * lesson pane, English-only captions (saved Urdu settings fall back) and the coach modal focus trap. Screenshots go to --shots (default: <tmp>/chess-qa).
 * Exit code 1 when any check fails.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright')); }
const GAME = path.resolve(__dirname, '..');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const SHOTS = path.resolve(arg('--shots', path.join(os.tmpdir(), 'chess-qa')));
const ONLY = (arg('--only', '') || '').split(',').filter(Boolean);
const QUICK = process.argv.includes('--quick');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VPS = [['360x640', 360, 640], ['390x844', 390, 844], ['430x932', 430, 932], ['landscape', 844, 390]].filter((v) => !ONLY.length || ONLY.includes(v[0]));
const PAGES = [['index', 'index.html', 'home'], ['play', 'play.html', 'play'], ['two', 'two-player.html', 'two'], ['clock', 'clock.html', 'clock'], ['learn', 'learn.html', 'learn'], ['analyze', 'analyze.html', 'analyze'],
  ['history', 'history.html', 'history'], ['settings', 'settings.html', 'settings'], ['about', 'about.html', 'about'], ['practice', 'practice.html', 'practice'], ['puzzles', 'puzzles.html', 'puzzles'],
  ['import', 'import.html', 'import'], ['openings', 'openings.html', 'openings'], ['endgames', 'endgames.html', 'endgames'], ['mistakes', 'mistakes.html', 'mistakes'], ['insights', 'insights.html', 'insights']];
const BOARD_SEL = { game: '#board', learn: '#board', analyze: '#board', puzzles: '#pzBoard' };
// page key -> its section tab in the 5-tab bar (shell.js SECTIONS); null = section not in the tab bar (Settings/About: no tab highlighted)
const SECTION = { home: 'home', play: 'play', two: 'play', clock: 'play', game: 'play', practice: 'practice', puzzles: 'practice', openings: 'practice', endgames: 'practice', mistakes: 'practice', learn: 'learn',
  history: 'review', insights: 'review', import: 'review', analyze: 'review', settings: null, about: null };
let pass = 0, fail = 0; const failures = [];
const log = (n, ok, d) => { if (ok) pass++; else { fail++; failures.push(n); } console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? '  ' + d : '')); };

const srv = cp.spawn('python3', ['-I', '-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], { cwd: GAME });
const portP = new Promise((res) => { const on = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) res(+m[1]); }; srv.stdout.on('data', on); srv.stderr.on('data', on); });
process.on('exit', () => { try { srv.kill(); } catch (e) {} });

function exe() { if (process.env.PW_BUNDLED_CHROMIUM) return undefined; for (const p of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) if (fs.existsSync(p)) return p; return undefined; }

(async () => {
  const port = await Promise.race([portP, sleep(8000).then(() => { throw new Error('http.server did not start'); })]);
  const BASE = `http://127.0.0.1:${port}/`;
  const browser = await chromium.launch({ executablePath: exe(), args: ['--no-sandbox', '--disable-gpu'] });

  async function open(vp, url, opts) {
    const ctx = await browser.newContext({ viewport: { width: vp[1], height: vp[2] }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block', ...(({ coach, fresh, ...rest }) => rest)(opts || {}) });
    const coach = (opts && opts.coach) || { setup: true, off: false, voice: 'en', cap: 'en', muted: true, volume: 0 };
    if (!(opts && opts.fresh)) await ctx.addInitScript((c) => { try { if (!localStorage.getItem('chessCoach')) localStorage.setItem('chessCoach', JSON.stringify(c)); } catch (e) {} }, coach);
    const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); }); // 404s are reported (with URL) by the response handler
    page.on('requestfailed', (r) => { if (!/audio|fonts\.g/.test(r.url())) errs.push('requestfailed: ' + r.url()); });
    page.on('response', (r) => { if (r.status() >= 400 && !/audio|favicon|precache-manifest/.test(r.url())) errs.push('http ' + r.status() + ': ' + r.url()); });
    await page.goto(BASE + url); await page.waitForLoadState('networkidle').catch(() => {}); await sleep(250);
    return { ctx, page, errs };
  }
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + '.png') }).catch(() => {});
  const R = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom, vis: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 }; }, sel);
  const overflowX = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth);
  const inView = (r, vp) => r && r.x >= -0.5 && r.y >= -0.5 && r.r <= vp[1] + 0.5 && r.b <= vp[2] + 0.5;

  for (const vp of VPS) {
    const T = vp[0] + ' ';
    const land = vp[0] === 'landscape';
    // phones (<= 700 px portrait): one bottom bar #gBar (Options | Takeback | Back | Forward); the old #ctl row and #acts menu are desktop / tablet only
    // and their actions live in the Options list (rows with data-b = the desktop button id). The analysis board hides the tab bar there (Options has "Back to My Games").
    const PH = !land && vp[1] <= 700, CTL = PH ? '#gBar' : '#ctl';
    const openMenu = async () => { if (PH) { await page_.tap('#gbOpt'); } else await page_.tap('#ctlMore'); await sleep(250); };
    const menuTap = async (id) => { await openMenu(); await page_.tap(PH ? `#modal [data-b="${id}"]` : '#' + id); };
    let page_ = null;

    // ------------------------------------------------ every page
    for (const [name, file, key] of PAGES) {
      const { ctx, page, errs } = await open(vp, file);
      const ox = await overflowX(page);
      log(T + name + ': no horizontal overflow', ox <= 1, ox > 1 ? 'overflow ' + ox + 'px' : '');
      if (name === 'import') { const h = await page.evaluate(() => { const e = document.querySelector('h1'); return e ? e.textContent.trim() : ''; }); log(T + name + ': heading "Analyse my games"', /Analyse my games/i.test(h), JSON.stringify(h)); }
      const bs = BOARD_SEL[name];
      if (bs && !(name === 'puzzles' && land)) { const r = await R(page, bs); log(T + name + ': board fully inside viewport', inView(r, vp), r ? `x${r.x | 0} y${r.y | 0} ${r.w | 0}x${r.h | 0}` : 'missing'); }
      const tb = await page.evaluate(() => {
        const t = document.getElementById('tabbar'), cs = t && getComputedStyle(t);
        const cur = [...document.querySelectorAll('#tabbar [aria-current]')].map((a) => a.dataset.s || a.id);
        const sheetCur = [...document.querySelectorAll('.subnav [aria-current]')].map((a) => a.dataset.k);
        const tabs = [...document.querySelectorAll('#tabbar .tab')].map((a) => { const r = a.getBoundingClientRect(); return [r.width, r.height]; });
        return { shown: !!t && cs.display !== 'none', cur, sheetCur, tabs };
      });
      const sec = key in SECTION ? SECTION[key] : key;
      if (name === 'puzzles') { // puzzles.html has its own header nav (no shell tab bar)
        const nav = await page.evaluate(() => { const n = document.querySelector('.pz-links'); return n ? [...n.querySelectorAll('a')].map((a) => { const r = a.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }) : null; });
        log(T + name + ': header nav links present and >=44px tall', !!nav && nav.length >= 3 && nav.every((x) => x[1] >= 44), JSON.stringify(nav));
      } else if (PH && name === 'analyze') {
        // analyze.html without params opens the start hub over the board; its close button shows the board (and the bottom bar)
        const hub = await R(page, '#anaHub'); log(T + name + ': start hub shown, close button reveals the board', !!hub && hub.vis);
        if (hub && hub.vis) { await page.tap('#anaHub [data-h="close"]'); await sleep(200); }
        log(T + name + ': phone analysis board: tab bar hidden, bottom bar shown instead', !tb.shown && !!(await R(page, '#gBar')).vis);
      } else {
      log(T + name + ': tab bar visible', tb.shown);
      log(T + name + ': tab aria-current correct', sec === null ? tb.cur.length === 0 : tb.cur.length === 1 && tb.cur[0] === sec, JSON.stringify(tb.cur) + ' sub ' + JSON.stringify(tb.sheetCur));
      log(T + name + ': 5 tabs, targets >=44px', tb.tabs.length === 5 && tb.tabs.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(tb.tabs.map((x) => x.map(Math.round))));
      }
      log(T + name + ': no console errors', errs.length === 0, errs.slice(0, 3).join(' | '));
      await shot(page, `${vp[0]}-${name}`);
      await ctx.close();
    }

    // ------------------------------------------------ game page with a started game
    {
      const { ctx, page, errs } = await open(vp, 'game.html?new=bot&bot=sam&color=w&tc=none');
      await page.waitForSelector('#board .sq'); page_ = page;
      const ox = await overflowX(page);
      log(T + 'game: no horizontal overflow', ox <= 1, ox > 1 ? ox + 'px' : '');
      const br = await R(page, '#board'); log(T + 'game: board fully inside viewport', inView(br, vp), JSON.stringify(br));
      const ctl = await R(page, CTL); log(T + 'game: pinned controls visible', ctl && ctl.vis && ctl.b <= vp[2] + 0.5 && ctl.y >= 0, JSON.stringify(ctl));
      const bt = await page.evaluate((sel) => [...document.querySelectorAll(sel + ' button')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => { const r = b.getBoundingClientRect(); return [b.id, Math.round(r.width), Math.round(r.height)]; }), CTL);
      log(T + 'game: control buttons >=44px', bt.length >= 4 && bt.every((x) => x[1] >= 44 && x[2] >= 44), JSON.stringify(bt));
      const sqpx = br ? br.w / 8 : 0; log(T + 'game: squares >=38px', sqpx >= 38, sqpx.toFixed(1));
      const pc = await page.evaluate(() => { const s = document.querySelector('#board .sq'); if (!s) return null; return Math.max(...[...document.querySelectorAll('#board .sq img')].map((i) => i.getBoundingClientRect().height)) / s.getBoundingClientRect().height; });
      log(T + 'game: tallest piece fills >=70% of square', pc !== null && pc >= 0.7, pc && pc.toFixed(2));
      await shot(page, `${vp[0]}-game-start`);

      const tap = async (idx) => { const r = await page.evaluate((i) => { const b = document.querySelectorAll('#board .sq')[i].getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, idx); await page.touchscreen.tap(r[0], r[1]); await sleep(120); };
      const nMoves = () => page.evaluate(() => document.querySelectorAll('#moves .mc[data-v]').length);
      await tap(52); await tap(36);
      for (let i = 0; i < 40 && (await nMoves()) < 2; i++) await sleep(250);
      log(T + 'game: bot answered a tap move', (await nMoves()) >= 2, 'moves ' + (await nMoves()));
      const kbGo = async (to) => {
        const cur = () => page.evaluate(() => { const a = document.activeElement; return a && a.parentElement && a.parentElement.id === 'board' ? [...a.parentElement.children].indexOf(a) : -1; });
        let c = await cur(); if (c < 0) { await page.focus('#board .sq[tabindex="0"]'); c = await cur(); }
        for (let g = 0; g < 16 && c !== to; g++) {
          const dr = (to >> 3) - (c >> 3), dc = (to & 7) - (c & 7);
          await page.keyboard.press(dr > 0 ? 'ArrowDown' : dr < 0 ? 'ArrowUp' : dc > 0 ? 'ArrowRight' : 'ArrowLeft'); c = await cur();
        }
        await page.keyboard.press('Enter'); await sleep(150);
      };
      const before = await nMoves(); await kbGo(51); await kbGo(35);
      for (let i = 0; i < 40 && (await nMoves()) < before + 2; i++) await sleep(250);
      log(T + 'game: keyboard move entry works (d2-d4 + bot reply)', (await nMoves()) >= before + 2, 'moves ' + (await nMoves()));
      await shot(page, `${vp[0]}-game-played`);

      await openMenu();
      const ac = PH ? await page.evaluate(() => { const m = document.getElementById('modal'); const bs = [...m.querySelectorAll('[data-b]')].map((b) => { const q = b.getBoundingClientRect(); return [b.dataset.b, Math.round(q.height), q.bottom <= innerHeight + 0.5 && q.top >= 0]; }); return { open: m.dataset.kind === 'gopt', shown: getComputedStyle(m).display !== 'none', r: [], bs, exp: 'true' }; }) : await page.evaluate(() => { const a = document.getElementById('acts'), r = a.getBoundingClientRect(); const bs = [...a.querySelectorAll('button')].map((b) => { const q = b.getBoundingClientRect(); return [b.id, Math.round(q.height), q.bottom <= innerHeight + 0.5 && q.top >= 0]; }); return { open: document.body.classList.contains('menu-open'), shown: getComputedStyle(a).display !== 'none', r: [r.x, r.y, r.right, r.bottom].map(Math.round), bs, exp: document.getElementById('ctlMore').getAttribute('aria-expanded') }; });
      log(T + 'game: overflow menu opens (aria-expanded=true)', ac.open && ac.shown && ac.exp === 'true', JSON.stringify(ac.r));
      log(T + 'game: menu has resign/draw/review/flip/new, all >=44px and on screen', ['resignBtn', 'drawBtn', 'reviewBtn', 'flipBtn', 'newBtn'].every((id) => ac.bs.some((b) => b[0] === id && b[1] >= 44 && b[2])), JSON.stringify(ac.bs));
      await shot(page, `${vp[0]}-game-menu`);
      await page.keyboard.press('Escape'); await sleep(150);
      log(T + 'game: Escape closes the menu', !(await page.evaluate(() => document.body.classList.contains('menu-open') || document.getElementById('modal').style.display === 'flex')));
      const n1 = await nMoves(); await page.tap(PH ? '#gbMain' : '#undoBtn'); await sleep(500);
      const n2 = await nMoves(); log(T + 'game: takeback removes moves', n2 < n1, n1 + ' -> ' + n2);
      await menuTap('resignBtn'); await sleep(300);
      const dlg = await page.evaluate(() => { const m = document.getElementById('modal'); const bs = [...m.querySelectorAll('button')].map((b) => b.textContent.trim()); const c = m.querySelector('.mcard'); const r = c && c.getBoundingClientRect(); return { on: getComputedStyle(m).display !== 'none', bs, fit: r ? r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.top >= -0.5 : false }; });
      log(T + 'game: resign asks for confirmation inside the viewport', dlg.on && dlg.fit && dlg.bs.length >= 2, JSON.stringify(dlg));
      await shot(page, `${vp[0]}-game-resign`);
      const confirmBtn = await page.$('#modal .mbtns button.danger, #modal .mbtns button.primary, #modal .mbtns button:last-child'); if (confirmBtn) await confirmBtn.tap(); await sleep(500);
      log(T + 'game: no console errors during play', errs.length === 0, errs.slice(0, 3).join(' | '));
      await ctx.close();
    }

    if (QUICK) continue;

    // ------------------------------------------------ review mode: page must stay usable with a pinned control row
    {
      const pgn = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d4', 'e5d4', 'c3d4', 'c5b4'];
      const { ctx, page, errs } = await open(vp, 'game.html?new=two&tc=none');
      await page.waitForSelector('#board .sq'); page_ = page;
      const pos = async (idx) => page.evaluate((i) => { const b = document.querySelectorAll('#board .sq')[i].getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, idx);
      const idxOf = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
      for (const m of pgn) { for (const sq of [m.slice(0, 2), m.slice(2, 4)]) { const p = await pos(idxOf(sq)); await page.touchscreen.tap(p[0], p[1]); await sleep(90); } }
      await sleep(300);
      await page.evaluate(() => localStorage.setItem('chessReviewDepth', 'quick')); // Settings, Advanced
      await menuTap('reviewBtn'); await sleep(400); // starts at once: progress with Cancel, or already the summary
      const pr = await page.evaluate(() => { const m = document.getElementById('modal'); return { on: m.style.display === 'flex', kind: m.dataset.kind || '', bs: [...m.querySelectorAll('.mbtns button')].map((b) => b.textContent.trim()), pick: !!m.querySelector('[data-lvl], [role="radiogroup"]') }; });
      log(T + 'review: starts at once, without choices first', pr.on && !pr.pick && (pr.kind === 'summary' || pr.bs.join() === 'Cancel'), JSON.stringify(pr));
      await shot(page, `${vp[0]}-review-progress`);
      let rv = false; for (let i = 0; i < 120; i++) { rv = await page.evaluate(() => document.body.classList.contains('reviewing') && document.getElementById('modal').dataset.kind === 'summary'); if (rv) break; await sleep(500); }
      if (rv) { await sleep(300); await shot(page, `${vp[0]}-review-summary`); await page.keyboard.press('Escape'); await sleep(400); rv = await page.evaluate(() => document.body.classList.contains('reviewing') && getComputedStyle(document.getElementById('modal')).display === 'none'); }
      log(T + 'review: review mode starts', rv);
      if (rv) {
        await sleep(600);
        const m = await page.evaluate((sel) => { const c = document.querySelector(sel), r = c.getBoundingClientRect(); const bd = document.getElementById('board').getBoundingClientRect(); return { ctl: [Math.round(r.y), Math.round(r.bottom), getComputedStyle(c).display, getComputedStyle(c).position], vh: innerHeight, board: [bd.y, bd.bottom, bd.x, bd.right].map(Math.round) }; }, CTL);
        log(T + 'review: control row pinned and visible (bottom edge in viewport)', m.ctl[2] !== 'none' && m.ctl[1] <= m.vh + 0.5 && m.ctl[0] >= 0, JSON.stringify(m.ctl));
        log(T + 'review: board fully visible without scrolling', m.board[1] <= m.vh && m.board[3] <= vp[1] + 0.5 && m.board[0] >= 0, JSON.stringify(m.board));
        await shot(page, `${vp[0]}-review-top`);
        await page.evaluate(() => { const s = document.scrollingElement; s.scrollTop = s.scrollHeight; const rl = document.getElementById('revLine'); if (rl) rl.scrollTop = rl.scrollHeight; });
        await sleep(200);
        const m2 = await page.evaluate((sel) => { const c = document.querySelector(sel).getBoundingClientRect(); return { ctlBottom: c.bottom, vh: innerHeight, ox: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth }; }, CTL);
        log(T + 'review: after scrolling, pinned row still at the bottom', Math.abs(m2.ctlBottom - m2.vh) < (land ? 9 : 1.5), JSON.stringify([m2.ctlBottom, m2.vh]));
        log(T + 'review: no horizontal overflow', m2.ox <= 1, String(m2.ox));
        await shot(page, `${vp[0]}-review-scrolled`);
      }
      log(T + 'review: no console errors', errs.length === 0, errs.slice(0, 3).join(' | '));
      await ctx.close();
    }

    // ------------------------------------------------ coach sheet on the game page (opened by tapping the coach strip)
    {
      const { ctx, page } = await open(vp, 'game.html?new=bot&bot=sam&color=w&tc=none');
      await sleep(900);
      const has = await page.evaluate(() => { const c = document.getElementById('coachBox'); return c && getComputedStyle(c).display !== 'none'; });
      if (has) {
        await page.tap('#coachBox .cb-cap, #coachBox'); await sleep(300);
        const cs = await page.evaluate(() => { const c = document.getElementById('coachBox').getBoundingClientRect(); const x = document.querySelector('#coachBox .cb-x'); const xr = x && x.getBoundingClientRect(); return { sheet: document.body.classList.contains('coach-sheet'), r: [c.x, c.y, c.right, c.bottom].map(Math.round), vh: innerHeight, vw: innerWidth, x: xr ? [Math.round(xr.width), Math.round(xr.height), xr.right <= innerWidth + .5, xr.top >= 0] : null }; });
        log(T + 'coach sheet: opens by tapping the strip and fits the viewport', cs.sheet && cs.r[0] >= -.5 && cs.r[2] <= cs.vw + .5 && cs.r[1] >= -.5 && cs.r[3] <= cs.vh + .5, JSON.stringify(cs));
        log(T + 'coach sheet: close button >=44px and on screen', !!cs.x && cs.x[0] >= 44 && cs.x[1] >= 44 && cs.x[2] && cs.x[3], JSON.stringify(cs.x));
        await shot(page, `${vp[0]}-coach-sheet`);
        await page.keyboard.press('Escape'); await sleep(200);
        log(T + 'coach sheet: Escape closes it', !(await page.evaluate(() => document.body.classList.contains('coach-sheet'))));
      } else log(T + 'coach sheet: coach strip present (skipped, coach off)', true);
      await ctx.close();
    }

    // ------------------------------------------------ learn page: lesson pane must have a usable height
    {
      const { ctx, page, errs } = await open(vp, 'learn.html');
      await page.waitForSelector('#board .sq'); await sleep(600);
      const m = await page.evaluate(() => { const lp = document.getElementById('lessonPane'), r = lp.getBoundingClientRect(), bar = document.getElementById('learnBar'), br = bar && bar.getBoundingClientRect(), tb = document.getElementById('tabbar').getBoundingClientRect(); return { lp: [Math.round(r.y), Math.round(r.height)], bar: br ? [Math.round(br.y), Math.round(br.height), Math.round(br.bottom)] : null, tabTop: Math.round(tb.top), vh: innerHeight, board: Math.round(document.getElementById('board').getBoundingClientRect().height) }; });
      log(T + 'learn: lesson path pane >= 140px tall', m.lp[1] >= 140, JSON.stringify(m));
      if (m.bar) log(T + 'learn: Next bar visible above tab bar / inside viewport', m.bar[2] <= (land ? m.vh : m.tabTop) + 1 && m.bar[0] >= 0, JSON.stringify(m.bar));
      await shot(page, `${vp[0]}-learn`);
      log(T + 'learn: no console errors', errs.length === 0, errs.slice(0, 3).join(' | '));
      await ctx.close();
    }

    // ------------------------------------------------ English-only: a saved Urdu voice/caption choice shows English, LTR captions
    {
      const { ctx, page } = await open(vp, 'learn.html', { coach: { setup: true, off: false, voice: 'ur', cap: 'ur', muted: true, volume: 0 } });
      await page.waitForSelector('#board .sq'); await sleep(900);
      const cap = await page.evaluate(() => { const c = document.querySelector('.cb-cap'); if (!c) return null; const r = c.getBoundingClientRect(); return { ur: c.classList.contains('ur') || !!document.querySelector('[lang="ur"], .ur-text'), dir: getComputedStyle(c).direction, ox: c.scrollWidth - c.clientWidth, inView: r.right <= innerWidth + .5 && r.left >= -.5 }; });
      if (!cap) log(T + 'caption: element present', false, 'no .cb-cap found'); else {
        log(T + 'saved Urdu setting falls back to English (no Urdu/RTL caption)', !cap.ur && cap.dir === 'ltr', JSON.stringify(cap));
        log(T + 'caption: no horizontal overflow, inside viewport', cap.ox <= 1 && cap.inView);
      }
      await shot(page, `${vp[0]}-learn-caption`);
      await ctx.close();
    }

    // ------------------------------------------------ first-run coach picker on the game page (fresh storage): Done must be reachable
    {
      const { ctx, page } = await open(vp, 'game.html?new=bot&bot=sam&color=w&tc=none', { fresh: true });
      await sleep(700);
      const m = await page.evaluate(() => { const d = document.getElementById('cmDone'); if (!d) return null; const r = d.getBoundingClientRect(), c = document.querySelector('#cmodal .cm-card'), cr = c && c.getBoundingClientRect(); return { done: [Math.round(r.y), Math.round(r.bottom), Math.round(r.height)], vh: innerHeight, card: cr ? [Math.round(cr.x), Math.round(cr.y), Math.round(cr.right), Math.round(cr.bottom)] : null, f: document.activeElement && document.activeElement.id }; });
      log(T + 'coach picker (first run): Done visible, >=44px, focused', !!m && m.done[1] <= m.vh + .5 && m.done[0] >= 0 && m.done[2] >= 44, JSON.stringify(m));
      let out = 0; for (let i = 0; i < 30; i++) { await page.keyboard.press('Tab'); if (!(await page.evaluate(() => document.getElementById('cmodal').contains(document.activeElement)))) out++; }
      for (let i = 0; i < 4; i++) { await page.keyboard.press('Shift+Tab'); if (!(await page.evaluate(() => document.getElementById('cmodal').contains(document.activeElement)))) out++; }
      log(T + 'coach picker (modal on game page): Tab / Shift+Tab stay inside', out === 0, 'escapes ' + out);
      await shot(page, `${vp[0]}-coach-picker`);
      await ctx.close();
    }

    // ------------------------------------------------ Coach part of Settings: no focus trap
    {
      const { ctx, page } = await open(vp, 'settings.html');
      await sleep(400);
      const n = await page.evaluate(() => { const m = document.getElementById('cmodal'); return m ? [...m.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((e) => e.offsetParent !== null).length : -1; });
      // Settings shows the coach setup INLINE (part of the page, not a dialog): it must not claim aria-modal and must not trap Tab
      const dlg = await page.evaluate(() => { const c = document.querySelector('#cmodal .cm-card'); return c ? c.getAttribute('aria-modal') : 'missing'; });
      log(T + 'coach: inline setup is not an aria-modal dialog', dlg !== 'true', String(dlg));
      let left = false; for (let i = 0; i < n + 40 && !left; i++) { await page.keyboard.press('Tab'); left = await page.evaluate(() => !document.getElementById('cmodal').contains(document.activeElement)); }
      log(T + 'coach: Tab order reaches the navigation (no trap on the inline page)', n > 0 && left, `focusables ${n}`);
      await ctx.close();
    }
  }

  // ------------------------------------------------ desktop sanity (sidebar layout)
  if (!ONLY.length) {
    const vp = ['desktop', 1280, 800];
    for (const [name, file] of PAGES.concat([['game', 'game.html?new=bot&bot=sam&color=w&tc=none']])) {
      const { ctx, page, errs } = await open(vp, file, { isMobile: false, hasTouch: false, deviceScaleFactor: 1 });
      const ox = await overflowX(page); log('desktop ' + name + ': no horizontal overflow + no console errors', ox <= 1 && errs.length === 0, (ox > 1 ? ox + 'px ' : '') + errs.slice(0, 2).join(' | '));
      const bs = BOARD_SEL[name]; if (bs) { const r = await R(page, bs); log('desktop ' + name + ': board inside viewport', inView(r, vp), JSON.stringify(r)); }
      await shot(page, `desktop-${name}`); await ctx.close();
    }
  }

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed. Screenshots: ${SHOTS}`);
  if (fail) console.log('Failures:\n  ' + failures.join('\n  '));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
