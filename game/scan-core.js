/* scan-core.js - pure logic of "Scan a board" (analyze.html): settings, picture maths, reading the model's output, checks. No DOM.
   UMD: global `ScanCore` (page and scan-worker.js) or require('./scan-core.js').
   Board = array of 64 (index 0 = a8 ... 63 = h1, like setup-core.js) holding null or 'wK' / 'bP' ...

   The model is ChessQ by Joel Seytre (PolyForm Noncommercial 1.0.0, see scan/LICENSES.txt and NOTICE.md). It is not in the repository:
   scripts/fetch-scan-model.sh puts it in scan/model/. MODEL.url is the only place that says where the app loads it from. */
(function (root) {
  'use strict';
  const MODEL = {
    url: 'scan/model/cq-vit-s-644-v6-seed1-onnx-int8-r1.onnx',
    // The same file at its publisher, pinned: https://huggingface.co/joelseytre/chessq-lite/resolve/a0393fdd5a7dfafd1a6d91e0d9b7c50aeacff025/cq-vit-s-644-v6-seed1-onnx-int8-r1.onnx
    sha256: 'b5469a816bbc0c0574c4c02da6aff95286b1e3c90cb233e4e3d8750e1eed6e51',
    bytes: 35905331,
    size: 644, // side of the square picture the model takes
  };
  const RUNTIME = { // ONNX Runtime Web 1.31.1 (MIT), unmodified, single-threaded use
    js: 'scan/ort-1.31.1/ort.wasm.bundle.min.mjs',
    jsSha256: '51bd7168175767324ab0acfcfc4ca94a096a3826e3ebac9ccc4f195eb865f8dd',
    jsBytes: 77024,
    url: 'scan/ort-1.31.1/ort-wasm-simd-threaded.wasm',
    sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
    bytes: 14848852,
  };
  const CACHE = 'chess-scan-v1'; // also named in sw.js, which keeps it when the app is updated
  const CLASSES = '.PNBRQKpnbrqk'; // the model's classes, in its output order; squares come as a8, b8 ... h1
  const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
  const LIMITS = { // chosen on one part of the test pictures, checked on the other (see README, "Scan a board")
    sure: 0.999,         // a square below this is marked: the model is often wrong at 0.99
    poor: 14,            // this many marked squares: a new photo is quicker than correcting
    none: 40,            // this many: not a board
    few: 5, fewMarks: 12, // hardly any pieces and this many marked squares: not a board either
    dark: 25, blur: 4,   // brightness (0..255) and sharpness, only used to say why a reading failed
    pixels: 64e6, side: 1600 };

  const FILES = [ // everything the first scan downloads
    { name: 'js', url: RUNTIME.js, sha256: RUNTIME.jsSha256, bytes: RUNTIME.jsBytes },
    { name: 'wasm', url: RUNTIME.url, sha256: RUNTIME.sha256, bytes: RUNTIME.bytes },
    { name: 'model', url: MODEL.url, sha256: MODEL.sha256, bytes: MODEL.bytes },
  ];
  const fileBytes = () => FILES.reduce((n, f) => n + f.bytes, 0);
  const mb = (n) => Math.round(n / 1e6) + ' MB';

  // ---- picture ----
  // Triangle-filter resize with antialiasing (what the model was trained with; canvas scaling differs between browsers).
  function weights(from, to) {
    const scale = from / to, support = Math.max(1, scale), out = [];
    for (let i = 0; i < to; i++) {
      const mid = (i + 0.5) * scale, a = Math.max(0, Math.round(mid - support)), b = Math.min(from, Math.round(mid + support));
      const w = new Float32Array(b - a); let sum = 0;
      for (let k = a; k < b; k++) { const v = Math.max(0, 1 - Math.abs((k + 0.5 - mid) / support)); w[k - a] = v; sum += v; }
      for (let k = 0; k < w.length; k++) w[k] /= sum || 1;
      out.push([a, w]);
    }
    return out;
  }
  function resize(rgba, w, h, size) { // -> Float32Array of 3 planes (red, green, blue), 0..255
    const out = new Float32Array(3 * size * size), tmp = new Float32Array(3 * size * h), wx = weights(w, size), wy = weights(h, size);
    for (let y = 0; y < h; y++) for (let x = 0; x < size; x++) {
      const a = wx[x][0], ww = wx[x][1]; let r = 0, g = 0, b = 0, p = (y * w + a) * 4;
      for (let k = 0; k < ww.length; k++, p += 4) { const v = ww[k]; r += v * rgba[p]; g += v * rgba[p + 1]; b += v * rgba[p + 2]; }
      const q = (y * size + x) * 3; tmp[q] = r; tmp[q + 1] = g; tmp[q + 2] = b;
    }
    const n = size * size;
    for (let y = 0; y < size; y++) {
      const a = wy[y][0], ww = wy[y][1];
      for (let k = 0; k < ww.length; k++) {
        const v = ww[k]; let q = (a + k) * size * 3, o = y * size;
        for (let x = 0; x < size; x++, q += 3, o++) { out[o] += v * tmp[q]; out[n + o] += v * tmp[q + 1]; out[2 * n + o] += v * tmp[q + 2]; }
      }
    }
    return out;
  }
  function normalise(planes) { // in place: the numbers the model was trained on
    const n = planes.length / 3;
    for (let c = 0; c < 3; c++) for (let i = c * n; i < (c + 1) * n; i++) planes[i] = (planes[i] / 255 - MEAN[c]) / STD[c];
    return planes;
  }
  function light(planes, size) { // mean brightness (0..255) and sharpness (spread of the Laplacian) of the picture as the model sees it
    const n = size * size, g = new Float32Array(n); let sum = 0;
    for (let i = 0; i < n; i++) { g[i] = 0.299 * planes[i] + 0.587 * planes[n + i] + 0.114 * planes[2 * n + i]; sum += g[i]; }
    let s = 0, s2 = 0, m = 0;
    for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) { const i = y * size + x, v = g[i - 1] + g[i + 1] + g[i - size] + g[i + size] - 4 * g[i]; s += v; s2 += v * v; m++; }
    return { mean: sum / n, sharp: s2 / m - (s / m) * (s / m) };
  }
  // Size of a picture reduced so that its longer side is at most `side`
  function fit(w, h, side) { const k = Math.min(1, side / Math.max(w, h)); return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }; }
  // Width and height from the first bytes of a JPEG or PNG (as stored, before EXIF rotation), to refuse a huge picture before it is decoded; null = unknown
  function imageSize(b) {
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) { const u = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0; return { w: u(16), h: u(20) }; }
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1]; if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return null;
  }

  // ---- reading ----
  function decode(logits, direction, limits) {
    if (!logits || logits.length !== 64 * 13) throw new Error('Unexpected model output');
    const board = Array(64).fill(null), sure = new Array(64), second = Array(64).fill(null);
    for (let s = 0; s < 64; s++) {
      let top = -Infinity, best = 0;
      for (let c = 0; c < 13; c++) { const v = logits[s * 13 + c]; if (!Number.isFinite(v)) throw new Error('Unexpected model output'); if (v > top) { top = v; best = c; } }
      let sum = 0, next = -Infinity, nb = 0;
      for (let c = 0; c < 13; c++) { const v = logits[s * 13 + c]; sum += Math.exp(v - top); if (c !== best && v > next) { next = v; nb = c; } }
      board[s] = piece(best); sure[s] = 1 / sum; second[s] = piece(nb);
    }
    const L = Object.assign({}, LIMITS, limits), low = sure.map((p) => p < L.sure), many = tooMany(board);
    const count = low.filter((x, i) => x || many[i]).length, guesses = low.filter(Boolean).length;
    // The direction points from e1 to e8 in the picture (cos: up, sin: right). White is at the bottom unless it points clearly down.
    const flip = !!(direction && direction.length === 2 && direction[0] < Math.cos(100 * Math.PI / 180));
    return { board, sure, second, low, count, guesses, flip };
  }
  // Pieces of which a side has more than it starts with: possible after a promotion, but more often one of them was read wrongly
  const USUAL = { K: 1, Q: 1, R: 2, B: 2, N: 2, P: 8 };
  function tooMany(board) { const n = {}; board.forEach((p) => { if (p) n[p] = (n[p] || 0) + 1; }); return board.map((p) => !!p && n[p] > USUAL[p[1]]); }
  function piece(c) { const ch = CLASSES[c]; return ch === '.' ? null : (c <= 6 ? 'w' : 'b') + ch.toUpperCase(); }

  // What to tell about a reading: 'none' (no board), 'dark', 'blur', 'poor' (mostly guesses) or 'ok'
  function verdict(read, pic, limits) {
    const L = Object.assign({}, LIMITS, limits), n = read.board.filter(Boolean).length;
    const bad = n < 2 || read.guesses >= L.none || (n <= L.few && read.guesses >= L.fewMarks), poor = read.count >= L.poor;
    if ((bad || poor) && pic && pic.mean < L.dark) return 'dark';
    if ((bad || poor) && pic && pic.sharp < L.blur) return 'blur';
    return bad ? 'none' : poor ? 'poor' : 'ok';
  }
  function turnQuarter(list) { // the reading turned a quarter clockwise, for when a wrong corner was taken for a1
    const out = new Array(64);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) out[c * 8 + (7 - r)] = list[r * 8 + c];
    return out;
  }

  // ---- checks before the analysis ----
  // turn: 'w', 'b' or '' while it is not chosen. S = SetupCore. Returns '' when there is nothing against it, else a sentence for the player.
  function problem(S, board, turn) {
    const w = S.validate({ board, turn: 'w' });
    if (!w.ok && w.code !== 'check') return w.error;
    const b = S.validate({ board, turn: 'b' });
    if (!w.ok && !b.ok) return 'Both kings are in check. That cannot happen in a game, so one of the pieces is wrong.';
    if (!turn) return '';
    const mine = turn === 'b' ? b : w;
    return mine.ok ? '' : `${turn === 'w' ? 'Black' : 'White'} is in check, so it must be ${turn === 'w' ? 'Black' : 'White'}'s turn, or one of the pieces is wrong.`;
  }

  const api = { MODEL, RUNTIME, CACHE, FILES, CLASSES, LIMITS, fileBytes, mb, weights, resize, normalise, light, fit, imageSize, decode, tooMany, verdict, turnQuarter, problem };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ScanCore = api;
})(typeof self !== 'undefined' ? self : globalThis);
