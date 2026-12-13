#!/usr/bin/env node
/* House-rule lint for the UI (stylesheets, the JS that renders markup / writes CSS, and the HTML pages).
 *   node scripts/lint-rules.js     exit 1 on any violation; build.js --check runs it
 * Also runs scripts/hues.js (every shade on its family hue) and scripts/meta.js --check (share tags on every page).
 * What it enforces, and where the rule is implemented:
 *   focus ring never removed (no outline:none / outline:0)                         vis/rules.css 2
 *   page heights in svh, never vh / dvh / lvh (no jump when mobile bars move)       app.css --vh100
 *   no text thinner than regular (font-weight < 400)                                vis/rules.css 4
 *   no radial gradients, glows-as-blobs or glass blur (backdrop-filter)             house style
 *   no all-caps labels (text-transform:uppercase)                                   vis/rules.css 5
 *   animations and transitions only on compositor properties (no width / height / top / left / all), so they hold >= 24 fps
 *   pulsing loops: only the allowed spinners / speaking indicators may run forever
 *   no middle dots or bullets as separators in UI text (use commas or separate elements)
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const SKIP = /^test_|data-embed|lessons-src|worker-src|sf-engine|bot-worker|engine\.js$|^sw\.js$/;
const list = (d, re) => fs.readdirSync(path.join(ROOT, d)).filter((f) => re.test(f) && !SKIP.test(f)).map((f) => (d === '.' ? f : d + '/' + f));
const FILES = [...list('.', /\.(css|js|html)$/), ...list('vis', /\.(css|js)$/), ...list('coach', /\.(css|js)$/)].filter((f) => f !== 'legacy.html');
// infinite animations that are allowed: loading spinners and the coach's speaking bars
const LOOP_OK = new Set(['uispin', 'exspin', 'imp-rot', 'bars', 'tipbounce', 'pglow', 'pzflame']);

const RULES = [
  ['focus ring removed', /outline\s*:\s*(none|0)\b/],
  ['vh / dvh / lvh unit (use svh or var(--vh100))', /\d(?:vh|dvh|lvh)\b/, (line) => !/--vh100:100vh;/.test(line)], // 100vh only as the fallback before @supports (height:100svh)
  ['font-weight under 400', /font-weight\s*:\s*(100|200|300|lighter)\b/],
  ['radial gradient', /radial-gradient\(|createRadialGradient\(/],
  ['glass blur', /backdrop-filter\s*:/],
  ['all-caps label', /text-transform\s*:\s*uppercase/],
  ['layout-property transition (use transform / opacity)', /transition\s*:[^;}"'`]*\b(all|width|height|top|left|right|bottom)\s+[\d.]+m?s/],
  ['middle dot / bullet separator in UI text', /[·•]/, (line) => !/^\s*(\/\/|\/?\*)/.test(line)],
];
const problems = [];
for (const f of FILES) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  src.split('\n').forEach((line, i) => {
    for (const [name, re, when] of RULES) if (re.test(line) && (!when || when(line))) problems.push(`${f}:${i + 1}: ${name}: ${line.trim().slice(0, 110)}`);
    for (const m of line.matchAll(/animation\s*:\s*([\w-]+)[^;}]*\binfinite\b/g)) if (!LOOP_OK.has(m[1])) problems.push(`${f}:${i + 1}: endless animation "${m[1]}" (pulses are not allowed; add it to LOOP_OK only if it is a spinner)`);
  });
  for (const m of src.matchAll(/@keyframes\s+([\w-]+)\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)) if (/\b(width|height|top|left|right|bottom)\s*:/.test(m[2])) problems.push(`${f}: @keyframes ${m[1]} animates a layout property`);
}
for (const p of problems) console.log(p);
let sub = 0;
for (const s of ['hues.js', 'meta.js']) { const r = cp.spawnSync(process.execPath, [path.join(__dirname, s), ...(s === 'meta.js' ? ['--check'] : [])], { stdio: 'inherit' }); if (r.status) sub++; }
if (!problems.length && !sub) console.log('lint-rules: all house rules hold');
process.exit(problems.length || sub ? 1 : 0);
