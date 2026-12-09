#!/usr/bin/env node
/* Regenerates the PWA store assets referenced by manifest.webmanifest:
 *   icons/screens/*.webp      install-dialog screenshots (narrow 780x1688, wide 1920x1080)
 *   icons/shortcuts/*.png     96x96 app-shortcut icons (Lucide glyphs from icons.js)
 * Usage: (serve game/ first, e.g. `cd game && python3 -m http.server 8080`)
 *   node scripts/make-screenshots.js [--base http://127.0.0.1:8080/] [--only icons|screens] [--keep-png]
 * Needs global Playwright + /usr/bin/google-chrome, and python3 with Pillow for the WebP step (falls back to PNG).
 * chess.com is stubbed from tests/chesscom-fixture.json, so no network is needed besides the local server.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright');
const GAME = path.resolve(__dirname, '..');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://127.0.0.1:8080/').replace(/\/?$/, '/');
const ONLY = arg('--only', '');
const KEEP_PNG = process.argv.includes('--keep-png');
const SCREENS = path.join(GAME, 'icons/screens'), SHORTCUTS = path.join(GAME, 'icons/shortcuts');
const FIX = JSON.parse(fs.readFileSync(path.join(GAME, 'tests/chesscom-fixture.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// keep in sync with manifest.webmanifest "shortcuts"
const SHORTCUT_ICONS = { play: 'swords', puzzles: 'puzzle', import: 'cloud-download', mistakes: 'target' };

function toWebp(png, out) {
  const py = 'import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB")\nim.save(sys.argv[2],"WEBP",quality=72,method=6)\n';
  const r = cp.spawnSync('python3', ['-I', '-c', py, png, out], { stdio: 'inherit' });
  return r.status === 0 && fs.existsSync(out);
}
function optimizePng(png) { // Pillow re-encode with optimize (palette-free, lossless); best effort
  cp.spawnSync('python3', ['-I', '-c', 'import sys\nfrom PIL import Image\nIm=Image.open(sys.argv[1]);Im.save(sys.argv[1],optimize=True)\n', png]);
}

async function stubChessCom(ctx) {
  // Playwright matches the most recently added route first: register the catch-all abort before the chess.com stub
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort()); // avatars etc.
  await ctx.route(/^https:\/\/(www\.)?api\.chess\.com\//, (route) => {
    const u = route.request().url();
    let body = null;
    if (/\/games\/archives\/?$/.test(u)) body = { archives: FIX.archives.archives || FIX.archives };
    else if (/\/games\/\d{4}\/\d{2}\/?$/.test(u)) body = FIX.month;
    else if (/\/stats\/?$/.test(u)) body = FIX.stats;
    else if (/\/pub\/player\/[^/]+\/?$/.test(u)) body = FIX.profile;
    if (!body) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":0,"message":"not found"}' });
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
}

async function shortcutIcons(browser) {
  fs.mkdirSync(SHORTCUTS, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 96, height: 96 }, deviceScaleFactor: 1 });
  await page.goto(BASE + 'icons.js'); // same origin, then build a blank document
  await page.setContent('<!doctype html><html><body style="margin:0"></body></html>');
  await page.addScriptTag({ url: BASE + 'icons.js' });
  for (const [name, glyph] of Object.entries(SHORTCUT_ICONS)) {
    await page.evaluate((g) => {
      document.body.innerHTML = '<div id="t" style="width:96px;height:96px;background:#81b64c;display:flex;align-items:center;justify-content:center;color:#1b2b10;font-size:52px">' + Icon(g) + '</div>';
      const s = document.querySelector('#t svg'); s.setAttribute('stroke-width', '2.25');
    }, glyph);
    const out = path.join(SHORTCUTS, name + '-96.png');
    await page.locator('#t').screenshot({ path: out });
    optimizePng(out);
    console.log('icon', path.relative(GAME, out), fs.statSync(out).size + ' B');
  }
  await page.close();
}

async function capture(browser, name, opts, prep) {
  const ctx = await browser.newContext({ viewport: opts.vp, deviceScaleFactor: opts.dsf, serviceWorkers: 'block', isMobile: !!opts.mobile, hasTouch: !!opts.mobile,
    colorScheme: 'dark', reducedMotion: 'reduce' });
  await stubChessCom(ctx);
  // a returning user: no first-run notes / onboarding; no install sheet
  await ctx.addInitScript(() => { try { localStorage.setItem('chessInstallNag', JSON.stringify({ dismissedAt: Date.now() })); if (!localStorage.getItem('chessCoach')) localStorage.setItem('chessCoach', JSON.stringify({ setup: true, muted: true })); } catch (e) {} });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('  pageerror', name, e.message));
  await prep(page);
  await sleep(600);
  const png = path.join(SCREENS, name + '.png');
  await page.screenshot({ path: png });
  const webp = png.replace(/\.png$/, '.webp');
  if (toWebp(png, webp)) { if (!KEEP_PNG) fs.unlinkSync(png); console.log('shot', path.relative(GAME, webp), fs.statSync(webp).size + ' B'); }
  else { optimizePng(png); console.log('shot (png fallback)', path.relative(GAME, png), fs.statSync(png).size + ' B'); }
  await ctx.close();
}

// algebraic square -> board index (white at the bottom: index 0 = a8)
const sqi = (s) => (8 - +s[1]) * 8 + (s.charCodeAt(0) - 97);
async function playMoves(page, moves) {
  for (const m of moves) {
    await page.click(`#board .sq[data-i="${sqi(m.slice(0, 2))}"]`); await sleep(120);
    await page.click(`#board .sq[data-i="${sqi(m.slice(2, 4))}"]`); await sleep(260);
  }
}
const OPENING = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d4', 'e5d4'];

async function importFlow(page) {
  await page.goto(BASE + 'import.html'); await page.waitForSelector('#impUser');
  await page.fill('#impUser', 'hikaru'); await page.press('#impUser', 'Enter');
  await sleep(2500);
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'] });
  try {
    if (ONLY !== 'screens') await shortcutIcons(browser);
    if (ONLY !== 'icons') {
      fs.mkdirSync(SCREENS, { recursive: true });
      const narrow = { vp: { width: 390, height: 844 }, dsf: 2, mobile: true };
      const wide = { vp: { width: 1280, height: 720 }, dsf: 1.5 };
      await capture(browser, 'narrow-home', narrow, async (p) => { await p.goto(BASE + 'index.html'); await p.waitForLoadState('networkidle'); });
      await capture(browser, 'narrow-game', narrow, async (p) => { await p.goto(BASE + 'game.html?new=two'); await p.waitForSelector('#board .sq'); await playMoves(p, OPENING); });
      await capture(browser, 'narrow-puzzles', narrow, async (p) => { await p.goto(BASE + 'puzzles.html'); await p.waitForLoadState('networkidle'); await sleep(800); });
      await capture(browser, 'wide-game', wide, async (p) => { await p.goto(BASE + 'game.html?new=two'); await p.waitForSelector('#board .sq'); await playMoves(p, OPENING); });
      await capture(browser, 'wide-import', wide, importFlow);
    }
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
