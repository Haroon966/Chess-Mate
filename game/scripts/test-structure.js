#!/usr/bin/env node
/* Structure test (Playwright global module + system Chrome): the next step on Home and Practice, and where links lead.
 *   NODE_PATH=$(npm root -g) node game/scripts/test-structure.js [--only steps,links,weekly,crawl,layout] [--shots <dir>]
 * steps:  three saved states (tests/seed-users.js): a new player, one unfinished game, thirty games with mistakes. The suggested step
 *         must be the right one and its button must start what it says.
 * links:  every old address (train.html, coach.html, puzzles.html?..., mistakes.html, the app shortcuts) and where it ends up, and that
 *         opening them leaves the saved data as it was.
 * weekly: the sentence of the week on Home, and the weekly report's example and practice (weekly-core.js).
 * crawl:  every link of every page works and none still uses an address that only forwards.
 * layout: Home, Practice, My mistakes and Settings on phones, light and dark, normal and 200% text: no sideways scrolling, 44 px targets.
 * Exit code 1 when a check fails.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright')); }
const GAME = path.resolve(__dirname, '..');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const ONLY = arg('--only', '').split(',').filter(Boolean), SHOTS = arg('--shots', '');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const USERS = require('../tests/seed-users.js')();
const NextStep = require('../next-step.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0; const failures = [];
const ok = (name, cond, more) => { if (cond) pass++; else failures.push(name); console.log((cond ? 'PASS ' : 'FAIL ') + name + (more != null && !cond ? '  ' + JSON.stringify(more) : '')); };

let BASE = '', browser = null;
async function open(user, o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: { width: o.w || 390, height: o.h || 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await ctx.addInitScript(([seed, theme, text]) => {
    try { if (!sessionStorage.seeded) { sessionStorage.seeded = '1'; for (const k in seed) localStorage.setItem(k, seed[k]); if (theme) localStorage.setItem('chessTheme', theme); } } catch (e) { /* no storage */ }
    if (text) addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = `html{-webkit-text-size-adjust:${text}% !important;text-size-adjust:${text}% !important}`; document.head.append(s); });
  }, [Object.assign({}, USERS[user], o.seed), o.theme, o.text]);
  await ctx.route((u) => /^https?:/.test(u.href) && !u.href.startsWith(BASE), (r) => r.abort());
  const p = await ctx.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept().catch(() => {}));
  const go = async (u) => { await p.goto(BASE + u, { waitUntil: 'load' }); await sleep(400); };
  const until = async (sel) => p.waitForSelector(sel, { state: 'visible', timeout: 12000 }).then(() => true, () => false);
  return { ctx, p, errs, go, until, at: () => p.url().slice(BASE.length) };
}
const step = (p) => p.evaluate(() => { const s = document.getElementById('nextStep'); return s && { id: s.dataset.step, n: document.querySelectorAll('.nx').length, why: s.querySelector('p').textContent, href: s.querySelector('a').getAttribute('href'), y: s.querySelector('a').getBoundingClientRect().bottom }; });

const PARTS = {
  async steps() {
    // [user, page, saved data on top, expected step, address after the button (start of it), what must be on the screen then]
    const today = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
    const noAna = (() => { const o = {}; for (const k in USERS.regular) if (/^chessAna|MissedTactics/.test(k)) o[k] = k === 'chessAnaIdx' || k === 'chessMissedTactics' ? '[]' : ''; return o; })();
    const CASES = [
      ['newUser', 'index.html', {}, 'first', 'game.html', '#board .sq'],
      ['newUser', 'practice.html', {}, 'daily', 'puzzles.html?mode=daily', '#pzBoard'],
      ['unfinished', 'index.html', {}, 'resume', 'game.html', '#board .sq'],
      ['unfinished', 'practice.html', {}, 'daily', 'puzzles.html?mode=daily', '#pzBoard'],
      ['regular', 'index.html', {}, 'mistakes', 'mistakes.html?start=due', '.mk-board'],
      ['regular', 'practice.html', {}, 'mistakes', 'mistakes.html?start=due', '.mk-board'],
      ['regular', 'index.html', noAna, 'review', 'game.html', '#board .sq'],
      ['regular', 'practice.html', Object.assign({}, noAna, { chessPuzzleMetaV1: JSON.stringify({ daily: { last: today } }) }), 'more', 'puzzles.html?tag=all', '#pzBoard'],
    ];
    for (const [user, page, seed, want, to, see] of CASES) {
      const T = await open(user, { w: 360, h: 640, seed }), n = `${user} ${page} (${want})`; await T.go(page);
      const s = await step(T.p); ok(n + ': the step', !!s && s.id === want && s.n === 1, s);
      ok(n + ': the button is on the first screen at 360x640', !!s && s.y < 584, s && s.y);
      if (SHOTS) await T.p.screenshot({ path: path.join(SHOTS, `step-${user}-${page.replace('.html', '')}-${want}.png`) });
      if (want === 'first') ok(n + ': target is FIRST_GAME', s.href === NextStep.FIRST_GAME.href, s.href);
      await T.p.tap('#nxGo'); const seen = await T.until(see); ok(n + ': the button leads there', seen && T.at().startsWith(to), T.at());
      ok(n + ': no errors', !T.errs.length, T.errs); await T.ctx.close();
    }
  },

  async links() {
    const T = await open('regular'), { p } = T;
    // [address, where it ends up, what is on the screen]
    const LINKS = [
      ['train.html', 'practice.html', '#nextStep'], ['train.html?source=pwa', 'practice.html?source=pwa', '#nextStep'],
      ['coach.html', 'settings.html#coach', '#cmodal .cc'], ['coach.html?source=pwa', 'settings.html?source=pwa#coach', '#cmodal .cc'],
      ['puzzles.html', 'puzzles.html', '#pzBoard'], ['puzzles.html?source=shortcut', 'puzzles.html?source=shortcut', '#pzBoard'],
      ['puzzles.html?mode=daily', 'puzzles.html?mode=daily', '#pzBoard'], ['puzzles.html?mode=rush', 'puzzles.html?mode=rush', '#pzTabRush[aria-pressed="true"]'],
      ['puzzles.html?tag=fork', 'puzzles.html?tag=fork', '#pzBoard'], ['puzzles.html?tag=endgame', 'puzzles.html?tag=endgame', '#pzBoard'], ['puzzles.html?tag=all', 'puzzles.html?tag=all', '#pzBoard'],
      ['puzzles.html?set=mistakes', 'puzzles.html?set=mistakes', '#pzBoard'],
      ['mistakes.html', 'mistakes.html', '#mkStart'], ['mistakes.html?source=shortcut', 'mistakes.html?source=shortcut', '#mkStart'], ['mistakes.html?start=due', 'mistakes.html?start=due', '.mk-board'],
      ['openings.html', 'openings.html', '.uihead, .op-top'], ['endgames.html', 'endgames.html', '.uihead'], ['endgames.html#kqk', 'endgames.html#kqk', '.eg-board'],
      ['practice.html?source=shortcut', 'practice.html?source=shortcut', '#nextStep'], ['index.html?source=pwa', 'index.html?source=pwa', '#nextStep'], ['insights.html', 'insights.html', '.ins-tiles'],
    ];
    await T.go('index.html'); const read = () => p.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage[k]]))), before = await read();
    for (const [from, to, see] of LINKS) {
      await T.go('about.html'); await p.goto(BASE + from).catch(() => {}); // a page that forwards interrupts the first load
      const seen = await T.until(see); await sleep(200);
      ok(`${from} opens ${to}`, seen && T.at() === to, { at: T.at(), seen });
    }
    const after = await read(), lost = Object.keys(before).filter((k) => !(k in after)), PROGRESS = /^chess(History|Ana|MissedTactics|MistakesSRS|CoachProgress|Coach$|OpeningsSRS|EndgamesV1|GameV1)/;
    ok('no saved key disappears', !lost.length, lost);
    const plain = (k, v) => { if (!/^chessAna:/.test(k) || !v) return v; const e = JSON.parse(v); delete e.noCause; (e.mist || []).forEach((m) => { delete m.cause; }); return JSON.stringify(e); }; // Insights adds the cause of each mistake to older analyses, nothing else
    const changed = Object.keys(before).filter((k) => PROGRESS.test(k) && plain(k, before[k]) !== plain(k, after[k])); ok('games, analyses, mistakes and lessons are unchanged', !changed.length, changed);
    ok('puzzle rating is unchanged', JSON.parse(after.chessPuzzlesV1).rating === JSON.parse(before.chessPuzzlesV1).rating);
    // Back from a forwarding page returns to the page before it, not to the forwarding page again
    await T.go('about.html'); await p.evaluate(() => { location.href = 'train.html'; }); await T.until('#nextStep'); await p.goBack(); await sleep(400); ok('Back skips the forwarding page', T.at() === 'about.html', T.at());
    // Practice: every row, and a theme
    await T.go('practice.html'); await p.tap('#prThemes summary'); await T.until('#prChips a'); const chips = await p.$$eval('#prChips a', (a) => a.map((x) => x.getAttribute('href')));
    ok('all puzzle themes are listed', chips.length >= 20 && chips.every((h) => /^puzzles\.html\?tag=\w+$/i.test(h)), chips);
    for (const [page, sel] of [['mistakes.html', '.uihead a'], ['openings.html', '.uihead a, .op-back'], ['endgames.html', '.uihead a']]) { await T.go(page); ok(page + ' leads back to Practice', await p.$eval(sel, (a) => a.getAttribute('href')) === 'practice.html'); }
    await T.go('mistakes.html'); ok('the Practice tab is the current one on My mistakes', await p.$eval('#tabbar .tab.cur, #tabbar .tab[aria-current]', (a) => a.dataset.s) === 'practice');
    // the coach picker in Settings saves, and Hear voice is there
    await T.go('settings.html'); const n = await p.$$eval('#cmodal .cc', (a) => a.length), hear = await p.$$eval('#cmodal .cc-hear', (a) => a.length); await p.tap('#cmodal .cc-name >> nth=1'); await sleep(200);
    ok('Settings: a coach can be chosen, each with Hear voice', n === 4 && hear === 4 && JSON.parse((await read()).chessCoach).coach !== JSON.parse(before.chessCoach).coach, { n, hear });
    ok('no errors', !T.errs.length, T.errs); await T.ctx.close();
  },

  async weekly() {
    const day = Date.now(), seed = {}, idx = JSON.parse(USERS.regular.chessAnaIdx), key = 'chessAna:' + idx[0].gid, e = JSON.parse(USERS.regular[key]); e.date = e.t = day; e.you = e.mist[0].side;
    let n = 0; e.mist.forEach((m) => { m.cause = m.side === e.you ? 'ignored-threat' : null; if (m.side === e.you) { m.kind = 'mistake'; n++; } }); if (n < 2) { e.mist.push(Object.assign({}, e.mist[0])); n++; }
    seed[key] = JSON.stringify(e); seed.chessWeekly = JSON.stringify({ [e.gid]: { d: day, m: 30, c: { 'ignored-threat': n } } });
    const N = await open('regular', { w: 360, h: 640 }); await N.go('index.html'); ok('Home shows no line without a weekly report', !(await N.p.$('.hd-week')) && !N.errs.length, N.errs);
    if (SHOTS) await N.p.screenshot({ path: path.join(SHOTS, 'home-without-week.png') }); await N.ctx.close();
    const T = await open('regular', { w: 360, h: 640, seed }), { p } = T; await T.go('index.html');
    const a = await p.$eval('.hd-week a', (x) => { const r = x.getBoundingClientRect(); return { t: x.textContent, h: r.height, right: r.right, go: document.getElementById('nxGo').getBoundingClientRect().bottom, over: document.documentElement.scrollWidth - innerWidth }; }).catch(() => null);
    ok('Home shows the sentence of the week under the next step', !!a && /^This week you most often did not answer a threat: /.test(a.t) && a.h >= 44 && a.right <= 360 && a.over <= 0 && a.go <= 584, a);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'home-with-week.png') });
    await p.tap('.hd-week a'); ok('it leads to the weekly report', await T.until('#wkCard .wk-top') && T.at() === 'insights.html', T.at());
    await p.tap('#wkPractise'); ok('Practise these positions starts exactly those', await T.until('.mk-board') && /^\d+ \/ \d+$/.test(await p.$eval('.mk-count', (x) => x.textContent)) && T.at() === 'mistakes.html', T.at());
    ok('the first one is a position with that cause', await p.$eval('.mk-task b', (x) => x.textContent).then((t) => e.mist.some((m) => m.cause && m.played === t), () => false));
    await p.tap('#mkBack'); ok('Back leads to My mistakes', await T.until('#mkStart'));
    await T.go('insights.html'); const ex = await p.$('#wkExample'); if (ex) { await ex.tap(); ok('the example opens on the board', await T.until('#board .sq') && /review=/.test(T.at()), T.at()); }
    ok('no errors', !T.errs.length, T.errs); await T.ctx.close();
  },

  async crawl() {
    const FORWARD = ['train.html', 'coach.html', 'legacy.html'], pages = fs.readdirSync(GAME).filter((f) => f.endsWith('.html') && !FORWARD.includes(f)), bad = new Set(), dead = new Set(), all = new Set();
    for (const user of ['newUser', 'regular']) {
      const T = await open(user);
      for (const f of pages) {
        await T.go(f); const hrefs = await T.p.$$eval('a[href]', (a) => a.map((x) => x.getAttribute('href')));
        for (const h of hrefs) { if (/^(https?:|mailto:|#|\.\/?$)/.test(h)) continue; const file = h.split(/[?#]/)[0]; all.add(h); if (FORWARD.includes(file)) bad.add(f + ': ' + h); else if (file && !fs.existsSync(path.join(GAME, file))) dead.add(f + ': ' + h); }
      }
      await T.ctx.close();
    }
    ok(`all ${all.size} different links on ${pages.length} pages lead to a page`, !dead.size, [...dead]); ok('no link uses an old address', !bad.size, [...bad]);
    const src = fs.readdirSync(GAME).filter((f) => /\.js$/.test(f) && !/^test_/.test(f)).concat('coach/coach-ui.js').filter((f) => /\b(train|coach|legacy)\.html\b/.test(fs.readFileSync(path.join(GAME, f), 'utf8')));
    ok('no script uses an old address', !src.length, src);
    const man = JSON.parse(fs.readFileSync(path.join(GAME, 'manifest.webmanifest'), 'utf8')); ok('app shortcuts lead to pages', man.shortcuts.every((s) => fs.existsSync(path.join(GAME, s.url.split('?')[0])) && !FORWARD.includes(s.url.split('?')[0])));
  },

  async layout() {
    const SIZES = [[360, 640], [390, 844], [430, 932], [844, 390]];
    for (const [w, h] of SIZES) for (const [theme, text] of [['dark', 0], ['light', 0], ['dark', 200]]) for (const user of text || theme === 'light' ? ['regular'] : ['newUser', 'unfinished', 'regular']) {
      const T = await open(user, { w, h, theme, text });
      for (const f of user === 'regular' ? ['index', 'practice', 'mistakes', 'settings', 'history'] : ['index', 'practice']) {
        await T.go(f + '.html'); if (f === 'practice') { await T.p.evaluate(() => { document.getElementById('prThemes').open = true; }); await T.until('#prChips a'); }
        const a = await T.p.evaluate(() => {
          const vis = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden'; }, small = [], cut = [];
          for (const e of document.querySelectorAll('a[href], button, select, summary, [role=button], [role=radio]')) { if (!vis(e) || e.closest('.sr-only')) continue; const r = e.getBoundingClientRect(); if (r.width < 43.5 || r.height < 43.5) small.push((e.id || e.className || e.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
          for (const e of document.querySelectorAll('.nx *, .uirow-t, .uirow-s, .hd-rh *, .btn, .gr-t, .gr-s, .chip')) if (vis(e) && getComputedStyle(e).display !== 'inline' && (e.scrollWidth > e.clientWidth + 1 || (getComputedStyle(e).overflow === 'hidden' && e.scrollHeight > e.clientHeight + 2))) cut.push((e.id || e.className || e.tagName) + ': ' + e.textContent.slice(0, 30));
          return { over: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth, small: [...new Set(small)].slice(0, 6), cut: [...new Set(cut)].slice(0, 6) };
        });
        const n = `${w}x${h} ${theme}${text ? ' text ' + text + '%' : ''} ${user} ${f}`;
        ok(n + ': fits, 44 px targets, no text cut off', a.over <= 1 && !a.small.length && !a.cut.length, a);
        if (SHOTS) await T.p.screenshot({ path: path.join(SHOTS, n.replace(/\W+/g, '-') + '.png'), fullPage: true });
      }
      ok(`${w}x${h} ${theme} ${text || 100}% ${user}: no errors`, !T.errs.length, T.errs); await T.ctx.close();
    }
  },
};

(async () => {
  const srv = cp.spawn('python3', ['-I', '-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], { cwd: GAME }); process.on('exit', () => { try { srv.kill(); } catch (e) { /* gone */ } });
  const port = await new Promise((res, rej) => { const on = (d) => { const m = /port (\d+)/.exec(String(d)); if (m) res(+m[1]); }; srv.stdout.on('data', on); srv.stderr.on('data', on); setTimeout(() => rej(new Error('http.server did not start')), 8000); });
  BASE = `http://127.0.0.1:${port}/`;
  const exe = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((x) => fs.existsSync(x));
  browser = await chromium.launch({ executablePath: process.env.PW_BUNDLED_CHROMIUM ? undefined : exe, args: ['--no-sandbox', '--disable-gpu'] });
  for (const k of Object.keys(PARTS)) if (!ONLY.length || ONLY.includes(k)) try { await PARTS[k](); } catch (e) { failures.push(k + ': stopped'); console.log('FAIL ' + k + ': stopped, ' + e.stack.split('\n').slice(0, 4).join(' ')); }
  await browser.close();
  console.log(`\n${pass} passed, ${failures.length} failed` + (failures.length ? '\n  ' + failures.join('\n  ') : ''));
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
