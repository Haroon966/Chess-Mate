#!/usr/bin/env node
/* Bot games in a browser (Playwright global module + system Chrome / chromium), voice on:
 *   node game/scripts/test-bot-play.js [--shots <dir>] [--only phone|desktop]
 *   node game/scripts/test-bot-play.js --count [another copy of game/]     only plays GAME_92 on a phone and counts messages and clips
 * On a phone and a desktop viewport, with every "Coach comments" choice and by drag, tap and keyboard: a queen blunder is played at once and
 * the coach talks about it afterwards (or not at all); promotion, a stalemate trap and walking into mate are played too; no greeting is spoken;
 * a whole game with long waits brings only messages about the player's own mistakes and the result; the setting works in Settings and in the
 * coach sheet during a game; the coach takes no board space on a phone while there is nothing to say. Exit code 1 when a check fails.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright')); }
const arg = (n) => { const k = process.argv.indexOf(n); return k > 0 ? process.argv[k + 1] || '.' : null; }, COUNT = arg('--count'), ONLY = arg('--only');
const GAME = COUNT && COUNT !== '.' ? path.resolve(COUNT) : path.resolve(__dirname, '..'), si = process.argv.indexOf('--shots'), SHOTS = si > 0 ? path.resolve(process.argv[si + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const log = (n, ok, d) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? '  ' + d : '')); };
const srv = cp.spawn('python3', ['-I', '-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], { cwd: GAME });
const portP = new Promise((res) => { const on = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) res(+m[1]); }; srv.stdout.on('data', on); srv.stderr.on('data', on); });
process.on('exit', () => { try { srv.kill(); } catch (e) {} });
const exe = () => (process.env.PW_BUNDLED_CHROMIUM ? undefined : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p)));
const QB = 'rnbqkbnr/ppp1pppp/8/3p4/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 2'; // 2.Qg4 hangs the queen to the c8 bishop

const GAME_92 = 'b1c3 e7e5 g1f3 f7f6 a2a4 f8c5 g2g4 a7a5 d2d3 b8c6 c1e3 c5e3 h2h4 e3f4 e2e4 g7g6 c3e2 d7d6 f1h3 c8d7 c2c4 d7e6 e2c3 b7b6 b2b3 g8e7 e1f1 e8d7 f1e2 a8a7 e2e1 h8g8 c3b1 c6d4 f3g1 e7c6 h3g2 d7e7 f2f3 h7h5 g1h3 f4h6 b1c3 e7f8 g4h5 g6h5 e1f1 f8e7 h3g1 f6f5 e4f5 e6f7 c3e4 h6g7 g1e2 d4e2 d1e2 d6d5 c4d5 c6d4 e2d1 f7d5 e4c3 c7c6 b3b4 a5b4 c3e4 d4f5 e4f2 f5e3 f1g1 e3d1 f2h3 d1c3 h3f2 c3a4 g1h2 g7f6 a1e1 a4c5 f3f4 g8g2 h2h3 g2f2 h1g1 f2f4 d3d4 a7a3 e1e3 a3e3 h3h2 f4h4'; // the same game as in coach/test_bot_play.js

(async () => {
  const BASE = `http://127.0.0.1:${await Promise.race([portP, sleep(8000).then(() => { throw new Error('http.server did not start'); })])}/`;
  const browser = await chromium.launch({ executablePath: exe(), args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  for (const [vp, o] of [['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ['desktop', { viewport: { width: 1280, height: 800 } }]].filter((x) => (COUNT ? x[0] === 'phone' : !ONLY || x[0] === ONLY))) {
    async function open(comments, query, fresh) {
      const ctx = await browser.newContext(Object.assign({ serviceWorkers: 'block' }, o)); await ctx.clock.install();
      await ctx.addInitScript(([cm, fr]) => {
        try { if (!fr && !localStorage.getItem('chessCoach')) localStorage.setItem('chessCoach', JSON.stringify({ setup: true, level: 'friendly', comments: cm, coach: 'ayesha', voice: 'en', cap: 'en', volume: 1, muted: false })); } catch (e) {}
        window.__voice = []; const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (/coach\/audio/.test(this.src)) window.__voice.push(this.src.replace(/^.*\/|\.mp3$/g, '')); return p.apply(this, arguments); };
      }, [comments, !!fresh]);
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
      CoachUI.onMove = function () { if (!T.move) { T.move = performance.now(); T.early = CoachUI._state().ST.ev !== ev; } else if (!T.reply) T.reply = performance.now(); const r = om.apply(this, arguments); if (T.hook == null) T.hook = performance.now() - T.move; return r; };
      const box = document.getElementById('coachBox'); new MutationObserver(() => { const e = CoachUI._state().ST.ev; if (e !== ev && T.move) { ev = e; if (e) (T.said = T.said || []).push({ t: performance.now(), id: e.id, en: e.caption.en, offers: e.offers }); } }).observe(box, { childList: true, subtree: true });
    });

    // the whole game against a scripted bot; two minutes of doing nothing before every fourth move
    const boardTop = (page) => page.evaluate(() => { const r = document.getElementById('board').getBoundingClientRect(); return [r.top, r.width].map(Math.round).join(); });
    async function wholeGame(comments) {
      const { ctx, page } = await open(comments, q());
      await page.evaluate(() => {
        const ST = CoachUI._state().ST, G = window.__g = { said: [], when: 'start', ply: 0, busy: 0, marks: 0 }; let cur = ST.ev; const deep = Coach.afterMoveDeep;
        Object.defineProperty(ST, 'ev', { get: () => cur, set: (e) => { cur = e; if (e) G.said.push({ when: G.when, ply: G.ply, id: e.id, en: e.caption.en }); } });
        Coach.afterMoveDeep = function () { const p = Promise.resolve(deep.apply(this, arguments)), f = () => { G.busy--; }; G.busy++; p.then(f, f); return p; };
        window.maybeBot = () => {}; __voice.length = 0; // the bot's moves come from the script
      });
      const tops = new Set(), L = GAME_92.split(' ');
      for (let k = 0; k < L.length; k++) {
        const a = L[k].slice(0, 2), b = L[k].slice(2, 4);
        if (k % 8 === 0) { await page.evaluate(() => { __g.when = 'idle'; }); await page.clock.runFor(120000); }
        await page.evaluate(([n, w]) => { __g.ply = n; __g.when = w; }, [k + 1, k % 2 ? 'bot' : 'me']);
        if (k % 2) await page.evaluate(([x, y]) => { const i = (n) => (8 - +n[1]) * 8 + n.charCodeAt(0) - 97; play(legalNow.find((m) => m.from === i(x) && m.to === i(y))); }, [a, b]);
        else {
          await HOW.tap(page, a, b); await page.waitForFunction((n) => moves.length === n, k + 1, { timeout: 5000 });
          await sleep(60); await page.waitForFunction(() => !__g.busy, null, { timeout: 20000 }); await sleep(60);
        }
        await page.evaluate(() => { const { T } = CoachUI._state(); __g.marks += over ? 0 : T.squares.length + T.arrows.length; });
        if (SHOTS && comments === 'mistakes' && (k === 9 || k === 13)) { await sleep(500); await page.screenshot({ path: path.join(SHOTS, `${vp}-game-${k === 9 ? 'nothing-to-say' : 'after-blunder'}.png`) }); }
        tops.add(await boardTop(page));
      }
      await sleep(900); if (SHOTS && comments === 'mistakes') await page.screenshot({ path: path.join(SHOTS, vp + '-game-end.png') });
      const r = await page.evaluate(() => ({ said: __g.said, marks: __g.marks, voice: __voice, over, n: Math.ceil(moves.length / 2) })); r.errs = page.errs; r.tops = [...tops]; await ctx.close(); return r;
    }
    if (COUNT) {
      const r = await wholeGame(undefined); console.log(`${GAME}\n${r.n} moves by the player, finished ${r.over}: ${r.said.length} messages (${r.said.filter((m) => m.when === 'idle').length} while waiting), ${r.voice.length} clips, ${r.marks} marks on the board, board places ${r.tops.join(' / ')}`);
      r.said.forEach((m) => console.log(m.ply, m.when, m.id, m.en)); console.log(r.voice.join(' ')); break;
    }
    for (const comments of ['mistakes', 'more', 'none']) {
      const T = `${vp} ${comments} whole game: `, r = await wholeGame(comments), end = r.said[r.said.length - 1], big = r.said.filter((m) => /^move\.(blunder|mistake|missed_mate|hung|bad_trade)|after_mistake/.test(m.id));
      console.log(`     ${r.n} moves, ${r.said.length} messages, ${r.voice.length} clips: ` + r.said.map((m) => m.ply + ' ' + m.en).join(' | '));
      log(T + 'played to the end', r.over && r.n >= 30 && !r.errs.length, r.n + ' moves ' + r.errs.join());
      log(T + 'nothing while waiting or after a bot move', !r.said.some((m) => m.when === 'idle' || (m.when === 'bot' && !/^end\./.test(m.id))));
      log(T + 'no hint and no mark on the board', !r.marks && !r.said.some((m) => /^(hint|idle|opp|status|teach|undo)\./.test(m.id)), r.marks + ' marks');
      log(T + 'the board never moves', r.tops.length === 1, r.tops.join(' / '));
      if (comments === 'none') log(T + 'silent', !r.said.length && !r.voice.length);
      else {
        log(T + (comments === 'none' ? '' : 'mistakes and the result' + (comments === 'more' ? ' and ordinary remarks' : ' only')), big.length > 2 && end.id === 'end.lose' && (comments === 'more' ? r.said.length > big.length + 5 : r.said.length === big.length + 1), `${big.length} about mistakes of ${r.said.length}`);
        log(T + 'spoken only after mistakes and at the end', r.voice.length > 2 && r.voice.length <= big.length + 1 && r.voice.every((c) => /^(end|move\.(blunder|mistake|missed_mate|bad_trade))/.test(c)), r.voice.join());
      }
    }
    for (const comments of ['mistakes', 'more', 'none']) for (const how of ['drag', 'tap', 'keyboard']) {
      const T = `${vp} ${comments} ${how}: `, { ctx, page } = await open(comments, q(QB));
      log(T + 'no voice on a new game', !(await page.evaluate(() => __voice.length)) && (comments === 'none' ? !(await page.evaluate(() => CoachUI._state().ST.ev)) : await page.evaluate(() => /^session\.(welcome|new_game)$/.test(CoachUI._state().ST.ev.id))), await page.evaluate(() => __voice.join()));
      await watch(page); await HOW[how](page, 'd1', 'g4');
      const now = await page.evaluate(() => ({ n: moves.length, san: sans[0], modal: [...document.querySelectorAll('[role=dialog]')].filter((e) => e.offsetParent && e.getBoundingClientRect().height).length }));
      log(T + 'queen blunder is on the board at once, nothing asked', now.n >= 1 && /^Qg4/.test(now.san) && !now.modal, JSON.stringify(now));
      await page.waitForFunction(() => moves.length >= 2, null, { timeout: 20000 }).catch(() => {});
      if (comments !== 'none') await page.waitForFunction(() => __tl.said && __tl.said.some((s) => /^move\./.test(s.id)), null, { timeout: 8000 }).catch(() => {});
      await sleep(1200);
      const tl = await page.evaluate(() => ({ lat: Math.round(__tl.move - __tl.up), early: __tl.early, hook: Math.round(__tl.hook), reply: Math.round(__tl.reply - __tl.move), said: (__tl.said || []).map((s) => ({ at: Math.round(s.t - __tl.move), id: s.id, en: s.en, offers: s.offers })), voice: __voice, btn: !!document.querySelector('[data-offer=takeback]'), n: moves.length }));
      const m = tl.said.find((s) => /^move\./.test(s.id));
      log(T + 'the coach neither spoke before the move nor held up the bot', !tl.early && tl.hook < 60 && tl.n >= 2, `move ${tl.lat} ms after release, hook ${tl.hook} ms, bot replied after ${tl.reply} ms`);
      if (comments === 'none') log(T + 'no comment on the move', !tl.said.length && !tl.voice.length, JSON.stringify(tl.said));
      else {
        log(T + 'blunder message after the move, still there after the bot\'s reply', !!m && m.at >= 0 && tl.said.length === 1 && tl.btn, m ? `${m.at} ms: ${m.en}` : JSON.stringify(tl.said));
        log(T + 'the blunder line is spoken', tl.voice.some((c) => c.startsWith(m ? m.id : '-')), tl.voice.join());
        if (SHOTS && how === 'tap') await page.screenshot({ path: path.join(SHOTS, `${vp}-${comments}-blunder.png`) });
        await page.evaluate(() => document.querySelector('[data-offer=takeback]').click()); log(T + 'Take back works', await page.evaluate(() => moves.length === 0));
      }
      log(T + 'no page errors', !page.errs.length, page.errs.join()); await ctx.close();
    }
    // other moves a coach might want to stop, by tap and drag
    for (const comments of ['mistakes', 'more', 'none']) for (const [name, fen, a, b, promo] of [['stalemate trap', 'k7/8/1K6/8/8/8/2Q5/8 w - - 0 1', 'c2', 'c7'], ['walking into mate', 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', 'g2', 'g4'], ['promotion to a knight', '7k/P7/8/8/8/8/6P1/K7 w - - 0 1', 'a7', 'a8', 1]]) for (const how of ['tap', 'drag']) {
      const { ctx, page } = await open(comments, q(fen)); await HOW[how](page, a, b);
      if (promo) { await page.waitForSelector('#promoChoices img'); await page.click('#promoChoices img[alt*=Knight]'); }
      const r = await page.evaluate(() => ({ n: moves.length, san: sans[0] })); log(`${vp} ${comments} ${how}: ${name} is played at once`, r.n >= 1 && !page.errs.length, r.san + ' ' + page.errs.join()); await ctx.close();
    }
    // greetings
    {
      const { ctx, page } = await open('mistakes', q(), true); const v = () => page.evaluate(() => __voice.splice(0).join()), id = () => page.evaluate(() => CoachUI._state().ST.ev && CoachUI._state().ST.ev.id);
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
      const l = await open('mistakes', 'learn.html'); await sleep(700); log(vp + ' Learn page: nothing is spoken on opening', !(await l.page.evaluate(() => __voice.length)) && !l.page.errs.length); await l.ctx.close();
    }
    // Hint stays in reach, gives a text hint only when pressed; an illegal try is explained; the setting is in the coach sheet and in Settings
    {
      const { ctx, page } = await open('mistakes', q()), st = () => page.evaluate(() => ({ id: CoachUI._state().ST.ev && CoachUI._state().ST.ev.id, voice: __voice.length, strip: document.getElementById('coachBox').getBoundingClientRect().height }));
      await HOW.tap(page, 'e2', 'e4'); await page.waitForFunction(() => moves.length === 2 && !thinking, null, { timeout: 20000 }); await sleep(1500);
      const idle = await st(), top = await boardTop(page); log(vp + ' good move: nothing is said' + (o.isMobile ? ' and the coach strip is gone' : ''), !idle.id && !idle.voice && (!o.isMobile || idle.strip === 0), JSON.stringify(idle));
      const hb = await page.evaluate(() => { const v = (e) => e && e.getBoundingClientRect().height ? e : null, e = v(document.getElementById('gbHint')) || v(document.getElementById('cbHint')); if (!e) return null; e.click(); return e.id; });
      await sleep(300); const h = await st(); log(vp + ' Hint is visible without a message and answers in text', !!hb && /^hint\./.test(h.id) && !h.voice, hb + ' ' + h.id);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, vp + '-hint-pressed.png') });
      await HOW.tap(page, 'a1', 'a5'); await sleep(200); const il = await st(); log(vp + ' illegal try is explained in text', /^illegal\./.test(il.id) && !il.voice, il.id);
      log(vp + ' the board stays where it was', (await boardTop(page)) === top);
      if (o.isMobile) { await page.click('#gbOptions, #gBar button >> nth=0'); await sleep(300); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, vp + '-options.png') }); await page.click('[data-o=coach]'); await sleep(400); }
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, vp + '-coach-sheet.png') });
      log(vp + ' Coach comments can be changed during a game', await page.isVisible('#cbTalk')); await page.selectOption('#cbTalk', 'none');
      await page.goto(BASE + 'settings.html#coach'); await page.waitForFunction(() => document.querySelectorAll('#cmodal .lv').length === 3);
      const sel = () => page.evaluate(() => [...document.querySelectorAll('#cmodal .lv.sel')].map((e) => e.dataset.lv).join()), names = await page.evaluate(() => [...document.querySelectorAll('#cmodal .lv b')].map((e) => e.textContent).join());
      log(vp + ' Settings shows the same choice, once', names === 'Only big mistakes,More comments,None' && (await sel()) === 'none' && !(await page.$('#coachComments')), names);
      await page.click('#cmodal .lv[data-lv=more]'); log(vp + ' Settings saves it at once', (await sel()) === 'more' && await page.evaluate(() => JSON.parse(localStorage.chessCoach).comments === 'more'));
      if (SHOTS) { await page.locator('#cmodal .cm-levels').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, vp + '-settings.png') }); }
      await page.goto(BASE + q()); await page.waitForFunction(() => window.CoachUI && CoachUI._state().ready); log(vp + ' and the next game uses it', await page.evaluate(() => CoachUI._state().S.comments === 'more'));
      await ctx.close();
    }
  }
  await browser.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
