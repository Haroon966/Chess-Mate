#!/usr/bin/env node
/* Bot games in a browser (Playwright global module + system Chrome / chromium), voice on:
 *   node game/scripts/test-bot-play.js [--shots <dir>]
 * On a phone and a desktop viewport, at every coach level and by drag, tap and keyboard: a queen blunder is played at once and the coach
 * talks about it afterwards; promotion, a stalemate trap and walking into mate are played too; no greeting is spoken on a first visit,
 * a new game, a resumed game or after changing coach, while the replay button and "Hear voice" are. Exit code 1 when a check fails.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright')); }
const GAME = path.resolve(__dirname, '..'), si = process.argv.indexOf('--shots'), SHOTS = si > 0 ? path.resolve(process.argv[si + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const log = (n, ok, d) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? '  ' + d : '')); };
const srv = cp.spawn('python3', ['-I', '-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], { cwd: GAME });
const portP = new Promise((res) => { const on = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) res(+m[1]); }; srv.stdout.on('data', on); srv.stderr.on('data', on); });
process.on('exit', () => { try { srv.kill(); } catch (e) {} });
const exe = () => (process.env.PW_BUNDLED_CHROMIUM ? undefined : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p)));
const QB = 'rnbqkbnr/ppp1pppp/8/3p4/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 2'; // 2.Qg4 hangs the queen to the c8 bishop

(async () => {
  const BASE = `http://127.0.0.1:${await Promise.race([portP, sleep(8000).then(() => { throw new Error('http.server did not start'); })])}/`;
  const browser = await chromium.launch({ executablePath: exe(), args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  for (const [vp, o] of [['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ['desktop', { viewport: { width: 1280, height: 800 } }]]) {
    async function open(level, query, fresh) {
      const ctx = await browser.newContext(Object.assign({ serviceWorkers: 'block' }, o));
      await ctx.addInitScript(([lv, fr]) => {
        try { if (!fr && !localStorage.getItem('chessCoach')) localStorage.setItem('chessCoach', JSON.stringify({ setup: true, off: false, level: lv, coach: 'ayesha', voice: 'en', cap: 'en', volume: 1, muted: false })); } catch (e) {}
        window.__voice = []; const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (/coach\/audio/.test(this.src)) window.__voice.push(this.src.replace(/^.*\/|\.mp3$/g, '')); return p.apply(this, arguments); };
      }, [level, !!fresh]);
      const page = await ctx.newPage(); page.errs = []; page.on('pageerror', (e) => page.errs.push(e.message));
      await page.goto(BASE + query); await page.waitForFunction(() => window.CoachUI && CoachUI._state().ready); await sleep(300);
      return { ctx, page };
    }
    const xy = (page, n) => page.evaluate((s) => { const i = (8 - +s[1]) * 8 + s.charCodeAt(0) - 97, r = document.getElementById('board').children[flipped ? 63 - i : i].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, n);
    const HOW = {
      async tap(page, a, b) { for (const s of [a, b]) { const [x, y] = await xy(page, s); if (o.hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); } },
      async drag(page, a, b) {
        const [x, y] = await xy(page, a), [u, v] = await xy(page, b);
        if (!o.hasTouch) { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + u) / 2, (y + v) / 2, { steps: 4 }); await page.mouse.move(u, v, { steps: 4 }); await page.mouse.up(); return; }
        const c = await page.context().newCDPSession(page), lift = 48, t = (type, p) => c.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] }); // the piece floats 48 px above the finger
        await t('touchStart', [x, y]); await t('touchMove', [x + 14, y + 14]); /* a drag starts after 6 px; one square up ends where the finger began */ for (let k = 1; k <= 6; k++) await t('touchMove', [x + (u - x) * k / 6, y + (v + lift - y) * k / 6]); await t('touchEnd');
      },
      async keyboard(page, a, b) {
        const go = async (s) => { await page.evaluate((n) => { const i = (8 - +n[1]) * 8 + n.charCodeAt(0) - 97; kbSq = i; document.getElementById('board').children[flipped ? 63 - i : i].focus(); }, s); await page.keyboard.press('Enter'); };
        await go(a); await go(b);
      },
    };
    const q = (fen) => 'game.html?new=bot&color=w&bot=' + BOT + (fen ? '&fen=' + encodeURIComponent(fen) : '');
    const BOT = require('../bots.js')[0].id;
    // a timeline inside the page: when the move was on the board, when the bot was asked, when the coach changed its line
    const watch = (page) => page.evaluate(() => {
      window.__tl = {}; const T = window.__tl, om = CoachUI.onMove, mb = maybeBot, n0 = moves.length; let ev = CoachUI._state().ST.ev;
      addEventListener('pointerup', () => { T.up = performance.now(); }, true); addEventListener('keydown', () => { T.up = performance.now(); }, true);
      CoachUI.onMove = function () { if (!T.move) { T.move = performance.now(); T.early = CoachUI._state().ST.ev !== ev; } else if (!T.reply) T.reply = performance.now(); const r = om.apply(this, arguments); if (!T.hook) T.hook = performance.now() - T.move; return r; };
      const box = document.getElementById('coachBox'); new MutationObserver(() => { const e = CoachUI._state().ST.ev; if (e !== ev && T.move) { ev = e; (T.said = T.said || []).push({ t: performance.now(), id: e.id, en: e.caption.en, offers: e.offers }); } }).observe(box, { childList: true, subtree: true });
    });

    for (const level of ['learn', 'friendly', 'serious']) for (const how of ['drag', 'tap', 'keyboard']) {
      const T = `${vp} ${level} ${how}: `, { ctx, page } = await open(level, q(QB));
      log(T + 'no voice on a new game', !(await page.evaluate(() => __voice.length)) && /^session\./.test(await page.evaluate(() => CoachUI._state().ST.ev.id)), await page.evaluate(() => __voice.join()));
      await watch(page); await HOW[how](page, 'd1', 'g4');
      const now = await page.evaluate(() => ({ n: moves.length, san: sans[0], modal: [...document.querySelectorAll('[role=dialog]')].filter((e) => e.offsetParent && e.getBoundingClientRect().height).length }));
      log(T + 'queen blunder is on the board at once, nothing asked', now.n >= 1 && /^Qg4/.test(now.san) && !now.modal, JSON.stringify(now));
      await page.waitForFunction(() => moves.length >= 2, null, { timeout: 20000 }).catch(() => {});
      if (level !== 'serious') await page.waitForFunction(() => __tl.said && __tl.said.some((s) => /^move\./.test(s.id)), null, { timeout: 8000 }).catch(() => {});
      await sleep(1200);
      const tl = await page.evaluate(() => ({ lat: Math.round(__tl.move - __tl.up), early: __tl.early, hook: Math.round(__tl.hook), reply: Math.round(__tl.reply - __tl.move), said: (__tl.said || []).map((s) => ({ at: Math.round(s.t - __tl.move), id: s.id, en: s.en, offers: s.offers })), voice: __voice, btn: !!document.querySelector('[data-offer=takeback]'), n: moves.length }));
      const m = tl.said.find((s) => /^move\./.test(s.id)), last = tl.said[tl.said.length - 1];
      log(T + 'the coach neither spoke before the move nor held up the bot', !tl.early && tl.hook < 60 && tl.n >= 2, `move ${tl.lat} ms after release, hook ${tl.hook} ms, bot replied after ${tl.reply} ms`);
      if (level === 'serious') log(T + 'no comment on the move at this level', !tl.said.length && !tl.voice.length, JSON.stringify(tl.said));
      else {
        log(T + 'blunder message after the move, still there after the bot\'s reply', !!m && m.at >= 0 && last.en.startsWith(m.en) && tl.btn, m ? `${m.at} ms: ${last.en}` : JSON.stringify(tl.said));
        log(T + 'the blunder line is spoken', tl.voice.some((c) => c.startsWith(m ? m.id : '-')), tl.voice.join());
        if (SHOTS && how === 'tap') await page.screenshot({ path: path.join(SHOTS, `${vp}-${level}-blunder.png`) });
        await page.evaluate(() => document.querySelector('[data-offer=takeback]').click()); log(T + 'Take back works', await page.evaluate(() => moves.length === 0));
      }
      log(T + 'no page errors', !page.errs.length, page.errs.join()); await ctx.close();
    }
    // other moves a coach might want to stop, by tap and drag
    for (const level of ['learn', 'friendly', 'serious']) for (const [name, fen, a, b, promo] of [['stalemate trap', 'k7/8/1K6/8/8/8/2Q5/8 w - - 0 1', 'c2', 'c7'], ['walking into mate', 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', 'g2', 'g4'], ['promotion to a knight', '7k/P7/8/8/8/8/6P1/K7 w - - 0 1', 'a7', 'a8', 1]]) for (const how of ['tap', 'drag']) {
      const { ctx, page } = await open(level, q(fen)); await HOW[how](page, a, b);
      if (promo) { await page.waitForSelector('#promoChoices img'); await page.click('#promoChoices img[alt*=Knight]'); }
      const r = await page.evaluate(() => ({ n: moves.length, san: sans[0] })); log(`${vp} ${level} ${how}: ${name} is played at once`, r.n >= 1 && !page.errs.length, r.san + ' ' + page.errs.join()); await ctx.close();
    }
    // greetings
    {
      const { ctx, page } = await open('friendly', q(), true); const v = () => page.evaluate(() => __voice.splice(0).join()), id = () => page.evaluate(() => CoachUI._state().ST.ev && CoachUI._state().ST.ev.id);
      await page.click('.cc-hear'); await sleep(400); log(vp + ' first visit: "Hear voice" plays', /session\.welcome_0/.test(await v()));
      await page.click('#cmDone'); await sleep(700);
      if (await page.evaluate(() => CoachUI.lessonActive())) await page.evaluate(() => CoachUI.leaveLessons());
      log(vp + ' first visit: welcome is text only', /^session\./.test(await id()) && !(await v()), await id());
      await page.evaluate(() => CoachUI.openSetup(false)); await page.click('.cc[data-id=bilal]'); await page.click('#cmDone'); await sleep(700);
      log(vp + ' new coach: hello is text only', (await id()) === 'session.coach_changed' && !(await v()), await id());
      await page.evaluate(() => document.getElementById('cbReplay').click()); await sleep(500); log(vp + ' replay button speaks the greeting', /session\.coach_changed/.test(await v()));
      await page.evaluate(() => newGame()); await sleep(700); log(vp + ' new game: greeting is text only', (await id()) === 'session.new_game' && !(await v()), await id());
      await HOW.tap(page, 'e2', 'e4'); await sleep(1500); await v();
      await page.reload(); await page.waitForFunction(() => window.CoachUI && CoachUI._state().ready); await sleep(800);
      log(vp + ' resumed game: greeting is text only', !(await page.evaluate(() => __voice.some((c) => c.startsWith('session.')))) && (await page.evaluate(() => moves.length)) >= 1, await id());
      await ctx.close();
      const l = await open('friendly', 'learn.html'); await sleep(700); log(vp + ' Learn page: level line is text only', !(await l.page.evaluate(() => __voice.length)) && /Learn mode|Let's learn/.test(await l.page.evaluate(() => document.getElementById('coachBox').textContent)), await l.page.evaluate(() => document.getElementById('coachBox').textContent.slice(0, 80))); await l.ctx.close();
    }
  }
  await browser.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
