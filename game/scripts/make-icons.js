#!/usr/bin/env node
/* Rasterises the master app icon game/icons/icon.svg (hand-written, original knight mark) into every PNG/ICO the PWA needs.
 *   node game/scripts/make-icons.js
 * Uses Playwright's Chromium (local or global install) as the SVG renderer, so no image libraries are needed.
 * Outputs (game/icons/): favicon-32.png, icon-192.png, icon-512.png (rounded tile, transparent corners),
 *   icon-maskable-512.png (full-bleed, mark inside the 80% safe zone), apple-touch-icon.png (180, opaque, iOS rounds it),
 *   favicon.ico (16/32/48 PNG entries). */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(cp.execSync('npm root -g').toString().trim() + '/playwright')); }

const OUT = path.join(__dirname, '..', 'icons');
const master = fs.readFileSync(path.join(OUT, 'icon.svg'), 'utf8');

// full-bleed square tile with the mark scaled about the centre
function fullBleed(scale) {
  let s = master.replace(/<rect width="512" height="512" rx="112"/, '<rect width="512" height="512"');
  s = s.replace(/<g id="mark"[\s\S]*<\/g>/, m => `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${m}</g>`);
  if (s === master) throw new Error('icon.svg structure changed: expected <rect rx="112"> and <g id="mark">');
  return s;
}

const JOBS = [
  { name: 'icon-512.png', size: 512, svg: master },
  { name: 'icon-192.png', size: 192, svg: master },
  { name: 'favicon-32.png', size: 32, svg: master },
  { name: 'icon-maskable-512.png', size: 512, svg: fullBleed(0.78) },
  { name: 'apple-touch-icon.png', size: 180, svg: fullBleed(0.9) },
  { name: 'ico-16', size: 16, svg: master },
  { name: 'ico-32', size: 32, svg: master },
  { name: 'ico-48', size: 48, svg: master },
];

function ico(pngs) { // ICO container with embedded PNG images (supported by every current browser/OS)
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(({ size, buf }, i) => {
    const e = 6 + 16 * i;
    head[e] = size % 256; head[e + 1] = size % 256; head[e + 2] = 0; head[e + 3] = 0;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(buf.length, e + 8); head.writeUInt32LE(off, e + 12);
    off += buf.length;
  });
  return Buffer.concat([head, ...pngs.map(p => p.buf)]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const icoParts = [];
  for (const j of JOBS) {
    await page.setViewportSize({ width: j.size, height: j.size });
    const uri = 'data:image/svg+xml;base64,' + Buffer.from(j.svg).toString('base64');
    await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${uri}" width="${j.size}" height="${j.size}" style="display:block"></body></html>`);
    await page.waitForFunction(() => document.images[0].complete);
    const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: j.size, height: j.size } });
    if (j.name.startsWith('ico-')) icoParts.push({ size: j.size, buf });
    else fs.writeFileSync(path.join(OUT, j.name), buf);
  }
  fs.writeFileSync(path.join(OUT, 'favicon.ico'), ico(icoParts));
  await browser.close();
  console.log('icons written to', OUT);
})().catch(e => { console.error(e); process.exit(1); });
