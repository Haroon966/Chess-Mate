#!/usr/bin/env node
/* Draws the link-preview image icons/og-image.png (1200x630) used by the Open Graph / Twitter tags (scripts/meta.js).
 *   node scripts/make-og.js
 * Built from the app's own pieces (pieces/*.png), board colours (theme.js, Walnut) and app mark (icons/icon.svg), in the
 * design tokens of the dark theme: one solid page colour, no glows. Needs global Playwright + /usr/bin/google-chrome;
 * runs from file://, no server or network.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright');
const GAME = path.resolve(__dirname, '..');
const OUT = path.join(GAME, 'icons/og-image.png');

// A position from the Italian Game after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 Nf6 5.d4 (rank 8 first)
const FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2BPP3/2P2N2/PP3PPP/RNBQK2R';
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const H = { k: 399, q: 387, r: 331, b: 360, n: 330, p: 266 };   // piece art heights (the ratios of the piece PNGs), so pieces stand on one baseline
const board = FEN.split('/').map((row) => row.replace(/\d/g, (d) => '.'.repeat(+d)).split(''));
let squares = '';
board.forEach((row, r) => row.forEach((c, f) => {
  const light = (r + f) % 2 === 0, piece = c === '.' ? '' : `<img src="../pieces/${c === c.toUpperCase() ? 'white' : 'black'}_${NAME[c.toLowerCase()]}.png" style="height:${(H[c.toLowerCase()] / 400) * 88}%" alt="">`;
  squares += `<i class="${light ? 'l' : 'd'}${(r === 6 && f === 3) || (r === 4 && f === 3) ? ' hl' : ''}">${piece}</i>`;
}));

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  :root{ --bg:#302e2b; --fg:#eeece9; --dim:#b5b0a8; --accent:#7bb751; --l:#f2d6bb; --d:#a4784a; }
  *{ box-sizing:border-box; } html,body{ margin:0; }
  body{ width:1200px; height:630px; background:var(--bg); color:var(--fg); font-family:"Segoe UI",system-ui,-apple-system,Roboto,"Noto Sans",Arial,sans-serif;
    display:flex; align-items:center; gap:56px; padding:0 48px 0 72px; -webkit-font-smoothing:antialiased; }
  .txt{ flex:1; min-width:0; }
  .mark{ width:104px; height:104px; border-radius:22%; display:block; margin-bottom:36px; }
  h1{ margin:0 0 20px; font-size:76px; line-height:1.05; font-weight:800; letter-spacing:-.02em; }
  p{ margin:0; max-width:520px; font-size:30px; line-height:1.4; color:var(--dim); }
  .b{ flex:none; width:534px; height:534px; display:grid; grid-template-columns:repeat(8,1fr); grid-template-rows:repeat(8,1fr); border-radius:10px; overflow:hidden;
    box-shadow:0 2px 0 rgb(31 27 19 / .5), 0 24px 48px rgb(31 27 19 / .55); }
  .b i{ position:relative; min-height:0; }
  .b i.l{ background:var(--l); } .b i.d{ background:var(--d); }
  .b i.hl::before{ content:""; position:absolute; inset:0; background:rgba(251,198,63,.5); }
  .b img{ position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:auto; max-width:94%; filter:drop-shadow(0 2px 2px rgb(31 27 19 / .45)); }
</style></head><body>
  <div class="txt"><img class="mark" src="../icons/icon.svg" alt=""><h1>Chess Mate</h1>
    <p>Play bots, solve puzzles and learn with a coach who talks you through every move.</p></div>
  <div class="b">${squares}</div>
</body></html>`;

(async () => {
  const tmp = path.join(GAME, 'scripts', '.og-tmp.html');
  fs.writeFileSync(tmp, html);
  const br = await chromium.launch({ executablePath: fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined });
  try {
    const pg = await br.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await pg.goto('file://' + tmp, { waitUntil: 'load' });
    await pg.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))));
    await pg.screenshot({ path: OUT, type: 'png' });
  } finally { await br.close(); fs.rmSync(tmp, { force: true }); }
  console.log(`make-og: wrote ${path.relative(GAME, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
})();
