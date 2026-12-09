// theme.js: appearance (dark / light / system) and board colour palette. Loaded synchronously in the <head> of every page
// (before the CSS paints) so there is no flash of the wrong theme. No dependencies; reads localStorage directly.
//   Settings keys: 'chessTheme' = 'dark' | 'light' | 'system' (default dark);  'chessSettings'.theme = board palette id.
//   Old board ids (green / brown / blue / gray / purple) are mapped to the nearest palette, so saved settings keep working.
// window.Theme = { get(), set(mode), resolved(), apply(), boards, board(), boardId(id), setBoard(id), applyBoard(id) }
(function (root) {
  'use strict';
  // l / d: light and dark squares; hl / hlTo: last-move from / to tint; sel / ring: selected square; dot: legal-move dot.
  const BOARDS = [
    { id: 'walnut', name: 'Walnut', l: '#ecd9b9', d: '#a8754f', hl: 'rgba(255,206,84,.42)', hlTo: 'rgba(255,196,64,.62)', sel: 'rgba(120,70,20,.45)', ring: 'rgba(255,214,120,.95)', dot: 'rgba(50,28,10,.32)' },
    { id: 'ocean', name: 'Ocean', l: '#d9e8e6', d: '#5b96a1', hl: 'rgba(255,230,120,.45)', hlTo: 'rgba(255,222,90,.65)', sel: 'rgba(10,90,110,.5)', ring: 'rgba(150,240,255,.9)', dot: 'rgba(8,40,52,.32)' },
    { id: 'slate', name: 'Slate', l: '#dde2e8', d: '#76869c', hl: 'rgba(255,214,102,.45)', hlTo: 'rgba(255,204,80,.65)', sel: 'rgba(40,70,130,.45)', ring: 'rgba(170,200,255,.95)', dot: 'rgba(18,28,48,.32)' },
    { id: 'sage', name: 'Sage', l: '#e2e8df', d: '#6f8b76', hl: 'rgba(250,226,110,.45)', hlTo: 'rgba(246,214,80,.65)', sel: 'rgba(30,70,45,.45)', ring: 'rgba(230,245,170,.95)', dot: 'rgba(20,45,28,.32)' },
    { id: 'rose', name: 'Rose', l: '#f0dfe0', d: '#a7798a', hl: 'rgba(255,220,130,.45)', hlTo: 'rgba(255,206,100,.65)', sel: 'rgba(110,40,80,.45)', ring: 'rgba(255,200,230,.95)', dot: 'rgba(60,20,40,.32)' },
    { id: 'marble', name: 'Marble', l: '#e9e7e2', d: '#8f8a80', hl: 'rgba(250,220,110,.48)', hlTo: 'rgba(245,205,70,.66)', sel: 'rgba(60,60,60,.42)', ring: 'rgba(255,230,140,.95)', dot: 'rgba(30,30,30,.3)' },
  ];
  const ALIAS = { green: 'walnut', brown: 'walnut', blue: 'slate', gray: 'marble', grey: 'marble', purple: 'rose' };
  const DEF_BOARD = 'walnut', MODES = ['dark', 'light', 'system'], DEF_MODE = 'dark';
  const META = { dark: '#262522', light: '#f3f1ec' };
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
    return t;
  }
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
})(window);
