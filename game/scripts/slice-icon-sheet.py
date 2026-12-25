#!/usr/bin/env python3 -I
"""Slice the AI-generated icon sheets (design/icon-sheet-v*.png, grids of icons on a dark background)
into transparent square WebP icons under icons/av/ (avatars) and icons/home/ (feature tiles).
Run from the repo root:  python3 -I game/scripts/slice-icon-sheet.py   (re-slices every sheet in SHEETS)"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.dirname(HERE)
DESIGN = os.path.join(os.path.dirname(GAME), 'design')
SIZE = 192          # output px (displayed at <= 92 CSS px, so 2x for retina)
THRESH = 28         # max channel difference from the background that still counts as background

# reading order of the v1 sheet: 6 columns x 5 rows
NAMES_V1 = [
    'av/sam', 'av/riya', 'av/cyrus', 'av/chloe', 'av/tariq', 'av/sana',
    'av/nadia', 'av/bilal', 'av/mehr', 'av/zain', 'av/p-pip', 'av/p-gina',
    'av/p-wally', 'av/p-rafi', 'av/p-sid', 'av/p-trixie', 'av/coach-ayesha', 'av/coach-sana',
    'av/coach-bilal', 'av/coach-hamza', 'home/play', 'home/puzzles', 'home/learn', 'home/openings',
    'home/endgames', 'home/analyze', 'home/mistakes', 'home/insights', 'home/two-players', '../../design/app-knight',
]
# sheet file -> (columns, rows, output names in reading order)
SHEETS = {
    'icon-sheet-v1.png': (6, 5, NAMES_V1),
    'icon-sheet-v2.png': (2, 1, ['home/import', 'home/clock']),
}

# pictures changed after the sheet was made: file -> (sheet, left, top). They are laid over the sheet before slicing.
EDITED = {
    'coach-ayesha.png': ('icon-sheet-v1.png', 1022, 440),
    'coach-sana.png': ('icon-sheet-v1.png', 1266, 440),
}

def runs(a, th=3, minlen=40):
    out, s = [], None
    for i, v in enumerate(list(a) + [0]):
        if v > th and s is None: s = i
        elif v <= th and s is not None:
            if i - s > minlen: out.append((s, i))
            s = None
    return out

def slice_sheet(sheet, ncols, nrows, names):
    img = Image.open(sheet).convert('RGB')
    for f, (on, x, y) in EDITED.items():
        if on == os.path.basename(sheet): img.paste(Image.open(os.path.join(DESIGN, f)).convert('RGB'), (x, y))
    a = np.asarray(img).astype(int)
    bg = a[5, 5]
    diff = np.abs(a - bg).max(axis=2)
    fg = diff > THRESH
    cols, rows = runs(fg.sum(0)), runs(fg.sum(1))
    if len(cols) != ncols or len(rows) != nrows:
        sys.exit(f'{sheet}: expected a {ncols}x{nrows} grid, found {len(cols)}x{len(rows)}')
    k = 0
    for (y0, y1) in rows:
        for (x0, x1) in cols:
            cell = fg[y0:y1, x0:x1]
            ys, xs = np.nonzero(cell)
            cy, cx = (ys.min() + ys.max()) / 2 + y0, (xs.min() + xs.max()) / 2 + x0
            half = max(ys.max() - ys.min(), xs.max() - xs.min()) / 2 + 4
            half = min(half, cx, cy, img.width - cx, img.height - cy)  # stay inside the sheet
            box = tuple(int(round(v)) for v in (cx - half, cy - half, cx + half, cy + half))
            crop = img.crop(box)
            # background = dark pixels connected to the crop border (flood fill), so dark parts inside an icon stay opaque
            m = Image.fromarray(((diff[box[1]:box[3], box[0]:box[2]] > THRESH) * 255).astype('uint8'), 'L').copy()
            w, h = m.size
            for seed in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
                if m.getpixel(seed) == 0: ImageDraw.floodfill(m, seed, 128)
            # keep only the shape touching the centre: drops slivers of the neighbouring icons
            keep = Image.fromarray(np.where(np.asarray(m) == 128, 0, 255).astype('uint8'), 'L').copy()
            ImageDraw.floodfill(keep, (w // 2, h // 2), 200)
            alpha = np.where(np.asarray(keep) == 200, 255, 0).astype('uint8')
            alpha = Image.fromarray(alpha, 'L').filter(ImageFilter.GaussianBlur(0.8))  # soften the cut edge
            out = crop.convert('RGBA'); out.putalpha(alpha)
            out = out.resize((SIZE, SIZE), Image.LANCZOS)
            dst = os.path.join(GAME, 'icons', names[k] + '.webp')
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            out.save(dst, 'WEBP', quality=88, method=6)
            k += 1
    print(f'{os.path.basename(sheet)}: wrote {k} icons')

if __name__ == '__main__':
    for f, (c, r, n) in SHEETS.items(): slice_sheet(os.path.join(DESIGN, f), c, r, n)
