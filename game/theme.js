// theme.js: appearance (dark / light / system) and board colour palette. Loaded synchronously in the <head> of every page
// (before the CSS paints) so there is no flash of the wrong theme. No dependencies; reads localStorage directly.
//   Settings keys: 'chessTheme' = 'dark' | 'light' | 'system' (default dark);  'chessSettings'.theme = board palette id.
//   Boards with tex:1 get a CSS texture from vis/boards.css (wood grain, marble veins). Old board ids (green / brown / blue / gray / purple) are mapped to the nearest palette, so saved settings keep working.
// window.Theme = { get(), set(mode), resolved(), apply(), boards, board(), boardId(id), setBoard(id), applyBoard(id) }
(function (root) {
  'use strict';
  // l / d: light and dark squares; hl / hlTo: last-move from / to tint; sel / ring: selected square; dot: legal-move dot.
  const BOARDS = [
    { id: 'walnut', name: 'Walnut', l: '#ecd9b9', d: '#a8754f', hl: 'rgba(255,206,84,.42)', hlTo: 'rgba(255,196,64,.62)', sel: 'rgba(120,70,20,.45)', ring: 'rgba(255,214,120,.95)', dot: 'rgba(50,28,10,.32)' },
    // textured boards: the grain / veining is drawn by vis/boards.css (keyed on <html data-board>), these are the base colours
    { id: 'wood', name: 'Wood', tex: 1, l: '#e9c995', d: '#b07440', hl: 'rgba(255,226,92,.45)', hlTo: 'rgba(255,214,60,.64)', sel: 'rgba(95,45,8,.46)', ring: 'rgba(255,236,160,.95)', dot: 'rgba(48,22,4,.36)' },
    { id: 'classic', name: 'Classic Green', l: '#eeeed2', d: '#769656', hl: 'rgba(246,246,105,.55)', hlTo: 'rgba(246,246,105,.8)', sel: 'rgba(20,85,30,.5)', ring: 'rgba(255,255,150,.95)', dot: 'rgba(0,0,0,.22)' },
    { id: 'marble', name: 'Marble', tex: 1, l: '#eeede9', d: '#8e9590', hl: 'rgba(250,214,90,.5)', hlTo: 'rgba(245,200,60,.68)', sel: 'rgba(40,52,48,.45)', ring: 'rgba(255,228,130,.95)', dot: 'rgba(24,30,28,.34)' },
    { id: 'ocean', name: 'Ocean', l: '#d9e8e6', d: '#5b96a1', hl: 'rgba(255,230,120,.45)', hlTo: 'rgba(255,222,90,.65)', sel: 'rgba(10,90,110,.5)', ring: 'rgba(150,240,255,.9)', dot: 'rgba(8,40,52,.32)' },
    { id: 'slate', name: 'Slate', l: '#dde2e8', d: '#76869c', hl: 'rgba(255,214,102,.45)', hlTo: 'rgba(255,204,80,.65)', sel: 'rgba(40,70,130,.45)', ring: 'rgba(170,200,255,.95)', dot: 'rgba(18,28,48,.32)' },
    { id: 'sage', name: 'Sage', l: '#e2e8df', d: '#6f8b76', hl: 'rgba(250,226,110,.45)', hlTo: 'rgba(246,214,80,.65)', sel: 'rgba(30,70,45,.45)', ring: 'rgba(230,245,170,.95)', dot: 'rgba(20,45,28,.32)' },
    { id: 'rose', name: 'Rose', l: '#f0dfe0', d: '#a7798a', hl: 'rgba(255,220,130,.45)', hlTo: 'rgba(255,206,100,.65)', sel: 'rgba(110,40,80,.45)', ring: 'rgba(255,200,230,.95)', dot: 'rgba(60,20,40,.32)' },
  ];
  // old ids keep resolving to what they showed before (green stays Walnut so a saved default does not change colour)
  const ALIAS = { green: 'walnut', brown: 'walnut', blue: 'slate', gray: 'marble', grey: 'marble', purple: 'rose' };
  const DEF_BOARD = 'walnut', MODES = ['dark', 'light', 'system'], DEF_MODE = 'dark';
  const META = { dark: '#302e2b', light: '#f3f1ec' };
  const de = document.documentElement;
  const ls = () => { try { return root.localStorage; } catch (e) { return null; } };
  const read = (k) => { try { return ls().getItem(k); } catch (e) { return null; } };
  const write = (k, v) => { try { ls().setItem(k, v); } catch (e) {} };
  const find = (id) => BOARDS.find((b) => b.id === id) || null;
  const boardId = (id) => { id = ALIAS[id] || id; return find(id) ? id : DEF_BOARD; };
  const settings = () => { try { return JSON.parse(read('chessSettings')) || {}; } catch (e) { return {}; } };
  const mq = root.matchMedia ? root.matchMedia('(prefers-color-scheme: light)') : null;

  function get() { const m = read('chessTheme'); return MODES.indexOf(m) >= 0 ? m : DEF_MODE; }
  function resolved() { const m = get(); return m === 'system' ? (mq && mq.matches ? 'light' : 'dark') : m; }
  function board() { return boardId(settings().theme); }
  function applyBoard(id) {
    const b = find(boardId(id)), s = de.style;
    s.setProperty('--lightsq', b.l); s.setProperty('--darksq', b.d); s.setProperty('--hl', b.hlTo);
    s.setProperty('--hl-from', b.hl); s.setProperty('--hl-to', b.hlTo); s.setProperty('--sel-bg', b.sel); s.setProperty('--sel-ring', b.ring); s.setProperty('--dot', b.dot);
    de.dataset.board = b.id;
    return b.id;
  }
  function apply() {
    const t = resolved();
    de.dataset.theme = t; de.style.colorScheme = t;
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', META[t]);
    applyBoard(board());
    if (document.body) syncMeta();
    return t;
  }
  // browser chrome (theme-color) matches whatever surface the page shows at its top edge: the page background on most pages,
  // the top bar on game / analyse / puzzles. Board squares at the very top (Learn on phones) fall back to the page colour.
  function syncMeta() {
    const m = document.querySelector('meta[name="theme-color"]'); if (!m || !document.body) return;
    let c = META[resolved()];
    try {
      let e = document.elementFromPoint((root.innerWidth || 2) / 2, 1);
      if (e && !(e.closest && e.closest('#board, .sq, .pz-board, [id$="Board"]'))) {
        for (; e && e.nodeType === 1; e = e.parentElement) { const bg = getComputedStyle(e).backgroundColor; const a = /rgba\([^)]*,\s*([\d.]+)\)/.exec(bg); if (bg && bg !== 'transparent' && (!a || +a[1] >= 0.95)) { c = bg; break; } }
      }
    } catch (err) {}
    m.setAttribute('content', c);
  }
  root.addEventListener('DOMContentLoaded', () => syncMeta()); root.addEventListener('load', () => syncMeta());
  function set(mode) { if (MODES.indexOf(mode) < 0) mode = DEF_MODE; write('chessTheme', mode); return apply(); }
  function setBoard(id) {
    id = boardId(id);
    const s = settings(); s.theme = id; write('chessSettings', JSON.stringify(s));
    return applyBoard(id);
  }

  if (mq) { const on = () => { if (get() === 'system') apply(); }; if (mq.addEventListener) mq.addEventListener('change', on); else if (mq.addListener) mq.addListener(on); }
  // another tab changed the appearance or the board: follow it live
  root.addEventListener('storage', (e) => { if (!e.key || e.key === 'chessTheme' || e.key === 'chessSettings') apply(); });

  root.Theme = { get, set, resolved, apply, boards: BOARDS, alias: ALIAS, board, boardId, setBoard, applyBoard, modes: MODES };
  apply();
  // launch splash (drawn by vis/brand.css): first page load of a session only; skipped under reduced motion and in automated browsers (add ?splash to force)
  try {
    const force = /[?&]splash\b/.test(root.location.search);
    if (force || (!root.sessionStorage.getItem('cmSplash') && !navigator.webdriver && !(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches))) {
      root.sessionStorage.setItem('cmSplash', '1');
      de.classList.add('cm-splash');
      setTimeout(() => de.classList.remove('cm-splash'), 700);
    }
  } catch (e) {}
})(window);
