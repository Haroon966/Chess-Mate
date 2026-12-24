#!/usr/bin/env node
/* Share / search meta tags for every page: description, Open Graph, Twitter card, canonical URL and the preview image.
 *   node scripts/meta.js          write the block into every page (between <!-- meta --> and <!-- /meta -->, right after <title>)
 *   node scripts/meta.js --check  exit 1 if any page's block is missing or differs from what this table produces (build.js runs this)
 * Link previews need absolute URLs, so SITE is the deployed GitHub Pages address (the deploy uploads game/ as the site root).
 * The preview image is icons/og-image.png (1200x630), drawn by scripts/make-og.js from the app's own board and pieces.
 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://haroon966.github.io/Chess-Mate/';
const IMAGE = { src: 'icons/og-image.png', w: 1200, h: 630, alt: 'Chess Mate: a chess board mid-game next to the app name' };

// page -> one sentence about what the page does (shown under the link in chats and search results)
const PAGES = {
  'index.html': 'Play chess against bots, solve puzzles, learn with a talking coach and review your games. Free, offline, no account.',
  'play.html': 'Pick a bot from beginner to strong club level, choose a colour and a time control, and play.',
  'two-player.html': 'Play a friend on one phone or computer, with an optional chess clock.',
  'clock.html': 'A chess clock for over-the-board games: presets, increments, delays and your own time controls.',
  'game.html': 'Your game in progress against a bot, with hints, takebacks and a coach who comments on your moves.',
  'learn.html': 'Step-by-step chess lessons with a coach who talks you through every idea on the board.',
  'puzzles.html': 'Chess puzzles with a daily puzzle, a timed mode and explanations of why the answer works.',
  'practice.html': 'Chess practice picked from your own games: due mistakes, missed tactics, puzzles by theme, openings and endgames.',
  'openings.html': 'Learn chess openings move by move, with an explanation for every move and spaced-repetition reviews.',
  'endgames.html': 'Practise chess endgames against the engine, from basic checkmates to rook endings.',
  'mistakes.html': 'Your own mistakes from analysed games, turned into puzzles you can practise.',
  'insights.html': 'Your strengths and weaknesses across analysed games: openings, game phases and accuracy over time.',
  'history.html': 'Every game you played in Chess Mate, ready to replay or analyse.',
  'import.html': 'Analyse your chess.com and Lichess games for free, as many as you like. The analysis runs on this device.',
  'analyze.html': 'An analysis board with an engine, an opening explorer and a position editor.',
  'settings.html': 'Appearance, board colours, sounds, your coach and its voice and backups for Chess Mate.',
  'about.html': 'Who made Chess Mate, what it uses and how your data stays on your device.',
};
const SKIP = new Set(['offline.html', '404.html', 'train.html', 'coach.html']); // not shareable pages (the last two only forward old links)

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function block(file, title) {
  const url = SITE + (file === 'index.html' ? '' : file), img = SITE + IMAGE.src, d = esc(PAGES[file]), t = esc(title);
  return [
    '<!-- meta: written by scripts/meta.js -->',
    `<meta name="description" content="${d}">`,
    `<link rel="canonical" href="${url}">`,
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Chess Mate">',
    `<meta property="og:title" content="${t}">`,
    `<meta property="og:description" content="${d}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${img}">`,
    `<meta property="og:image:width" content="${IMAGE.w}">`,
    `<meta property="og:image:height" content="${IMAGE.h}">`,
    `<meta property="og:image:alt" content="${esc(IMAGE.alt)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${t}">`,
    `<meta name="twitter:description" content="${d}">`,
    `<meta name="twitter:image" content="${img}">`,
    '<!-- /meta -->',
  ].join('\n');
}

const CHECK = process.argv.includes('--check');
const problems = [];
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && !SKIP.has(f)).sort();
for (const f of pages) {
  if (!PAGES[f]) { problems.push(`${f}: no description in scripts/meta.js PAGES`); continue; }
  const p = path.join(ROOT, f), src = fs.readFileSync(p, 'utf8');
  const tm = /<title>([^<]*)<\/title>/.exec(src); if (!tm) { problems.push(`${f}: no <title>`); continue; }
  const want = block(f, tm[1].replace(/&amp;/g, '&'));
  let out = src.replace(/\n?<!-- meta: written by scripts\/meta\.js -->[\s\S]*?<!-- \/meta -->/, '');
  out = out.replace(/\n<meta name="description" content="[^"]*">/, ''); // a hand-written description is replaced by the table's
  out = out.replace(/(<title>[^<]*<\/title>)/, `$1\n${want}`);
  if (out === src) continue;
  if (CHECK) problems.push(`${f}: meta tags out of date (run: node scripts/meta.js)`);
  else { fs.writeFileSync(p, out); console.log('meta: wrote ' + f); }
}
if (!fs.existsSync(path.join(ROOT, IMAGE.src))) problems.push(`${IMAGE.src} missing (run: node scripts/make-og.js)`);
for (const m of problems) console.log(m);
process.exit(problems.length ? 1 : 0);
