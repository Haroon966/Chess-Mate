#!/usr/bin/env node
/* Colour-family lint: every shade of a colour keeps that colour's hue.
 *   node scripts/hues.js          report colours whose OKLCH hue is off their family's hue (exit 1 when any)
 *   node scripts/hues.js --fix    rewrite them in place: same lightness and chroma, family hue (chroma lowered only if needed to stay in sRGB)
 * Scans the stylesheets and the JS that writes CSS / canvas colours. Board squares (theme.js BOARDS) are checked per palette:
 * the light and dark square of one board share one hue.
 * Families are hue ranges in OKLCH degrees. Near-greys are the neutral family (see family()); pure white / black and
 * colourless greys used only as alpha tints (rgba(0,0,0,a), rgba(255,255,255,a)) are left alone.
 * A colour outside every range is reported as "no family": give it one here, or pick a colour from an existing family.
 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const FIX = process.argv.includes('--fix');

// [name, from, to, hue]: the hue every member is snapped to. Ordered; first match wins.
const FAMILIES = [
  ['blunder', 5, 19, 12], ['danger', 19, 30.5, 27], ['mistake', 30.5, 38, 32], ['book', 38, 46, 40], ['orange', 46, 63, 56],
  ['amber', 63, 76.5, 73], ['gold', 76.5, 92.5, 86], ['inaccuracy', 92.5, 103, 96], ['hint', 103, 118, 109], ['green', 118, 152, 134],
  ['excellent', 152, 175, 166], ['teal', 175, 200, 186], ['cyan', 200, 225, 215], ['sky', 225, 246.5, 242], ['blue', 246.5, 266, 257], ['navy', 266, 280, 274], ['violet', 280, 297, 288],
  ['purple', 297, 312, 303], ['magenta', 330, 350, 341],
];
const NEUTRAL_HUE = 80, NEUTRAL_MAX_C = 0.03, NEUTRAL_ANY_HUE_C = 0.008, NEUTRAL_ZONE = 20;
// colours whose hue alone puts them in the wrong family: the dark-theme inaccuracy text sits at hue 91; the share card's
// background shades are one navy
const MEMBER = { '#c4a752': 'inaccuracy', '#0e3a45': 'navy', '#24204a': 'navy' };

const FILES = () => {
  const out = [];
  const add = (d, re) => { for (const f of fs.readdirSync(path.join(ROOT, d))) if (re.test(f) && !/^test_|data-embed|lessons-src|worker-src|sf-engine|bot-worker|engine\.js$/.test(f)) out.push(path.posix.join(d, f)); };
  add('.', /\.(css|js|html)$/); add('vis', /\.(css|js)$/); add('coach', /\.(css|js)$/);
  return out.map((f) => f.replace(/^\.\//, ''));
};

// ---- OKLCH <-> sRGB ----
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function toOklch(r, g, b) {
  [r, g, b] = [r, g, b].map((x) => lin(x / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}
function fromOklch(L, C, H) {
  const A = C * Math.cos((H * Math.PI) / 180), B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
function snapRgb(L, C, H) { // lower chroma until the colour fits in sRGB
  for (let c = C; c >= 0; c -= 0.002) { const v = fromOklch(L, c, H); if (v.every((x) => x >= -1e-4 && x <= 1 + 1e-4)) return v.map((x) => Math.round(gam(Math.min(1, Math.max(0, x))) * 255)); }
  return fromOklch(L, 0, H).map((x) => Math.round(gam(Math.min(1, Math.max(0, x))) * 255));
}
const hex = (rgb) => '#' + rgb.map((x) => x.toString(16).padStart(2, '0')).join('');
const hueDist = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// Neutral: almost no chroma, or a little chroma on (or near) the neutral hue. Tinted greys of another family (Learn's teal
// panels, slate) keep that family. Deciding on the family hue, not the raw hue, keeps --fix stable when run twice.
function family(h6, C, H) {
  if (MEMBER[h6]) return FAMILIES.find((f) => f[0] === MEMBER[h6]);
  const f = FAMILIES.find(([, a, b]) => H >= a && H < b) || null;
  if (C < NEUTRAL_ANY_HUE_C || (C < NEUTRAL_MAX_C && hueDist(f ? f[3] : H, NEUTRAL_HUE) <= NEUTRAL_ZONE)) return ['neutral', 0, 360, NEUTRAL_HUE];
  return f;
}
// returns null (fine), {to:[r,g,b]} (off hue) or {orphan:true}
function judge(rgb, isAlphaTint) {
  const h6 = hex(rgb), [L, C, H] = toOklch(...rgb);
  if (C < 0.002) {
    if (isAlphaTint || L < 0.03 || L > 0.985) return null;       // white, black, alpha tints of either
    const to = snapRgb(L, 0.004, NEUTRAL_HUE); return hex(to) === h6 ? null : { to, fam: 'neutral' };
  }
  const f = family(h6, C, H); if (!f) return { orphan: true };
  if (hueDist(H, f[3]) <= 1.5) return null;
  const to = snapRgb(L, C, f[3]);
  // 8-bit rounding: a low-chroma shade may not get closer to the family hue than it already is
  return hex(to) === h6 || hueDist(H, f[3]) <= hueDist(toOklch(...to)[2], f[3]) + 0.5 ? null : { to, fam: f[0] };
}

const RE = /(#[0-9a-fA-F]{6}\b)|(rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*([,)]))/g;
let bad = 0, fixed = 0; const orphans = [];
for (const f of FILES()) {
  const full = path.join(ROOT, f), src = fs.readFileSync(full, 'utf8');
  let lineNo = 1, last = 0;
  const out = src.replace(RE, (m, h6, rgbStr, r, g, b, end, off) => {
    for (; last < off; last++) if (src[last] === '\n') lineNo++;
    let rgb, alpha = false;
    if (h6) rgb = [1, 3, 5].map((i) => parseInt(h6.slice(i, i + 2), 16));
    else { rgb = [+r, +g, +b]; alpha = end === ',' && /^rgba/i.test(rgbStr); }
    if (f === 'theme.js' && /\bl: '|d: '/.test(src.slice(src.lastIndexOf('\n', off), off))) return m; // board squares: handled below
    const v = judge(rgb, alpha && ((rgb[0] === rgb[1] && rgb[1] === rgb[2])));
    if (!v) return m;
    if (v.orphan) { orphans.push(`${f}:${lineNo} ${m}`); return m; }
    bad++;
    if (!FIX) { console.log(`${f}:${lineNo} ${m} is off the ${v.fam} hue (use ${hex(v.to)})`); return m; }
    fixed++;
    return h6 ? (h6 === h6.toUpperCase() ? hex(v.to).toUpperCase() : hex(v.to)) : rgbStr.replace(/\(\s*\d+\s*,\s*\d+\s*,\s*\d+/, `(${v.to.join(',')}`);
  });
  if (FIX && out !== src) fs.writeFileSync(full, out);
}

// board palettes: light and dark square of one board share a hue (the chroma-weighted mean of the two)
{
  const t = fs.readFileSync(path.join(ROOT, 'theme.js'), 'utf8');
  let out = t;
  for (const m of t.matchAll(/\{ id: '(\w+)'[^\n]*?l: '(#[0-9a-f]{6})', d: '(#[0-9a-f]{6})'/g)) {
    const [, id, lh, dh] = m, rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const a = toOklch(...rgb(lh)), b = toOklch(...rgb(dh));
    if (hueDist(a[2], b[2]) <= 1.5) continue;
    // circular weighted mean
    const x = a[1] * Math.cos((a[2] * Math.PI) / 180) + b[1] * Math.cos((b[2] * Math.PI) / 180), y = a[1] * Math.sin((a[2] * Math.PI) / 180) + b[1] * Math.sin((b[2] * Math.PI) / 180);
    const H = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, nl = hex(snapRgb(a[0], a[1], H)), nd = hex(snapRgb(b[0], b[1], H));
    if (nl === lh && nd === dh) continue; // as close as 8-bit sRGB gets
    bad++;
    if (!FIX) { console.log(`theme.js board ${id}: squares ${lh} / ${dh} differ in hue (use ${nl} / ${nd})`); continue; }
    fixed++; out = out.replace(`l: '${lh}', d: '${dh}'`, `l: '${nl}', d: '${nd}'`);
  }
  if (FIX && out !== t) fs.writeFileSync(path.join(ROOT, 'theme.js'), out);
}

for (const o of orphans) console.log(`no family: ${o}`);
if (FIX) console.log(`hues: rewrote ${fixed} colour${fixed === 1 ? '' : 's'}${orphans.length ? `, ${orphans.length} without a family` : ''}`);
else if (!bad && !orphans.length) console.log('hues: every shade is on its family hue');
process.exit(!FIX && (bad || orphans.length) ? 1 : 0);
