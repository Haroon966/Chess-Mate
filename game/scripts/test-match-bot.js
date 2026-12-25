#!/usr/bin/env node
/* Playwright: "Your match" from the Play page to the history: strength and reason before the game, the same strength during it and after
 * a reload, rated at that strength, the next strength after the game, and in My Games.
 *   node game/scripts/test-match-bot.js   (global playwright + Chrome) */
'use strict';
const path = require('path'), fs = require('fs'), cp = require('child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright')); }
const GAME = path.resolve(__dirname, '..'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const srv = cp.spawn('python3', ['-I', '-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], { cwd: GAME });
const portP = new Promise((res) => { const on = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) res(+m[1]); }; srv.stdout.on('data', on); srv.stderr.on('data', on); });
process.on('exit', () => { try { srv.kill(); } catch (e) {} });
const exe = process.env.PW_BUNDLED_CHROMIUM ? undefined : ['/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
(async () => {
  const B = `http://127.0.0.1:${await portP}/`, browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('chessCoach')) localStorage.setItem('chessCoach', JSON.stringify({ setup: true, off: true, voice: 'en', cap: 'en', muted: true })); } catch (e) {} });
  const p = await ctx.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const txt = (s) => p.evaluate((q) => { const e = document.querySelector(q); return e ? e.textContent.replace(/\s+/g, ' ') : ''; }, s);
  const play = async (from, to) => { await p.waitForFunction(() => !thinking && positions && last().turn === humanColor(), null, { timeout: 20000 }); await p.evaluate(([a, b]) => { const i = (n) => (8 - +n[1]) * 8 + n.charCodeAt(0) - 97, m = legalNow.find((x) => x.from === i(a) && x.to === i(b)) || legalNow[0]; window.play ? window.play(m) : eval('play')(m); }, [from, to]); };

  await p.goto(B + 'play.html'); await p.waitForSelector('#mgrid');
  ok(/Your match/.test(await txt('#mgrid')) && /500/.test(await txt('#mgrid .bkelo')) && /start easy/.test(await txt('#mgrid')), 'new player: Your match, 500, with the reason');
  ok(/bot=match-500/.test(await p.getAttribute('#goBtn', 'href')) && /Play your match/.test(await txt('#goBtn')), 'selected for a new player, the button carries the strength');
  await p.click('#goBtn'); await p.waitForFunction(() => typeof cfg !== 'undefined' && cfg.bot);
  ok(await p.evaluate(() => cfg.bot.id) === 'match-500', 'the game is against match-500');
  await play('e2', 'e4'); await p.waitForFunction(() => moves.length >= 2, null, { timeout: 20000 });
  // a rated win elsewhere must not change the strength of a running game, nor a reload
  await p.evaluate(() => Rating.record({ gid: 'other', t: Date.now(), bot: 'cyrus', elo: 700, result: '1-0', color: 'w', plies: 40, first: 'w' }));
  await p.reload(); await p.waitForFunction(() => typeof cfg !== 'undefined' && cfg.bot);
  ok(await p.evaluate(() => cfg.bot.id) === 'match-500', 'resumed at the same strength');
  await p.goto(B + 'play.html'); await p.waitForSelector('#mgrid');
  ok(/Your match/.test(await txt('#resume')), 'the resume bar names the bot');
  await p.goto(B + 'game.html?mode=bot'); await p.waitForFunction(() => typeof cfg !== 'undefined' && cfg.bot);
  await p.evaluate(() => { setResult({ winner: humanColor(), kind: 'resign', text: 'The bot resigned' }); }); await p.waitForSelector('#matchNext');
  const next = await txt('#matchNext'), lv = +(/Next game: (\d+)/.exec(next) || [])[1];
  ok(lv > 500 && /Up from 500 last time, because/.test(next), 'after a win: ' + next);
  ok(await p.evaluate(() => { const x = Store.history.list()[0]; return x.bot === 'match-500' && x.elo === 500 && Rating.state().pts.some((q) => q.bot === 'match-500' && q.elo === 500); }), 'history and rating keep the strength 500');
  await p.evaluate(() => { closeModal(); rematch(); });
  ok(await p.evaluate(() => cfg.bot.elo) === lv, 'the rematch is at the announced strength');
  await p.goto(B + 'history.html'); await sleep(500);
  ok(/Your.match/.test(await txt('body')) && /500/.test(await txt('body')), 'My Games shows the bot with its strength');
  await p.goto(B + 'insights.html'); await sleep(500);
  ok(await p.evaluate(() => !!document.querySelector('#insMyR')), 'Insights opens with the rating');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  console.log(`match bot: ${pass} passed, ${fail} failed`); await browser.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.stack); process.exit(1); });
