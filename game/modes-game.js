// modes-game.js: what the other game modes (variants.js) add to the board screen (game.html). app.js calls the few hooks below; they do
// nothing in a standard game. Uses app.js globals (cfg, positions, flipped, ...) when called, never while loading.
(function (root) {
  'use strict';
  const Modes = root.Modes, V = root.Variants;
  const v = () => (typeof cfg !== 'undefined' && cfg && cfg.variant) || '';
  const el = (id) => document.getElementById(id);
  const title = () => Modes.name(v());

  // after every render(): what a mode draws on top of the usual board
  function after() {
    const k = v(), b = document.body;
    if (k) b.dataset.variant = k; else { if (b.dataset.variant) delete b.dataset.variant; return; }
    const rv = el('reviewBtn'); if (rv) rv.hidden = true;
    if (k === 'koth') V.HILL.forEach((sq) => { // the frame is the same for both board directions
      const n = flipped ? 63 - sq : sq, d = el('board').children[n]; if (!d) return;
      d.insertAdjacentHTML('afterbegin', `<i class="hillm ${n < 32 ? 't' : 'b'} ${(n & 7) < 4 ? 'l' : 'r'}"></i>`);
      d.setAttribute('aria-label', d.getAttribute('aria-label') + ', middle square');
    });
  }
  // ---------------------------------------------------------------- crazyhouse: the hand sits in the player's bar, in place of the captured pieces
  const NAMES = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen' };
  const touchable = (c) => atLatest() && !over && !thinking && last().turn === c && (!botColor() || c === humanColor());
  function bar(c) {
    if (v() !== 'zh') return null;
    const h = cur().hand[c], mine = !botColor() || c === humanColor(), can = touchable(c);
    return `<div class="hand${mine ? '' : ' small'}" role="group" aria-label="${c === 'w' ? 'White' : 'Black'}'s hand">` + V.DROP.split('').map((t, i) => {
      const on = selected === 64 + i && can, lab = `${NAMES[t]}, ${h[i]} in hand`, img = `<img src="pieces/${c === 'w' ? 'white' : 'black'}_${NAMES[t]}.png" alt="" draggable="false"><b>${h[i] || ''}</b>`;
      return mine ? `<button type="button" class="hp${h[i] ? '' : ' none'}${on ? ' on' : ''}" data-h="${64 + i}" aria-label="${lab}" aria-pressed="${on}"${can && h[i] ? '' : ' disabled'}>${img}</button>`
        : h[i] ? `<span class="hp" role="img" aria-label="${lab}">${img}</span>` : '';
    }).join('') + '</div>';
  }
  function pick(from) { sfx('pick'); selected = selected === from ? -1 : from; render(); }
  let hd = null; // the hand piece under the finger: { from, was, x, y, ghost }
  function setup() {
    for (const id of ['topBar', 'botBar']) {
      const box = el(id); if (!box) continue;
      const lift = (e) => (e.pointerType === 'touch' ? TOUCH_LIFT : 0), clear = () => { if (hd && hd.overEl) hd.overEl.classList.remove('dragover'); };
      box.addEventListener('pointerdown', (e) => {
        const b = e.button === 0 && e.target.closest('.hp[data-h]:not(:disabled)'); if (!b) return;
        e.preventDefault(); clearMarks(); const from = +b.dataset.h; hd = { from, was: selected === from, x: e.clientX, y: e.clientY, src: b.querySelector('img').src, ghost: null };
        box.setPointerCapture(e.pointerId); if (!hd.was) pick(from);
      });
      box.addEventListener('pointermove', (e) => {
        if (!hd) return;
        if (!hd.ghost) {
          if (Math.hypot(e.clientX - hd.x, e.clientY - hd.y) < 6) return;
          const g = hd.ghost = document.createElement('img'); g.id = 'ghost'; g.src = hd.src; g.alt = ''; g.style.height = el('board').clientWidth / 8 * (lift(e) ? 1.3 : 1) + 'px'; document.body.appendChild(g);
        }
        hd.ghost.style.left = e.clientX + 'px'; hd.ghost.style.top = e.clientY - lift(e) + 'px';
        const i = sqAt(e.clientX, e.clientY - lift(e)), d = i >= 0 ? el('board').children[flipped ? 63 - i : i] : null;
        if (d !== hd.overEl) { clear(); hd.overEl = d; if (d && d.classList.contains('hint')) d.classList.add('dragover'); }
      });
      const end = (e) => {
        if (!hd) return; const d = hd; clear(); hd = null;
        if (!d.ghost) { if (d.was && e.type === 'pointerup') pick(d.from); return; }
        d.ghost.remove(); const to = e.type === 'pointerup' ? sqAt(e.clientX, e.clientY - lift(e)) : -1;
        if (to >= 0 && touchable(last().turn) && legalNow.some((m) => m.from === d.from && m.to === to)) { selected = d.from; click(to); } else { selected = d.from; render(); }
      };
      box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
      box.addEventListener('click', (e) => { // Enter or Space: choose the piece, then the arrow keys and Enter on the board
        const b = e.detail === 0 && e.target.closest('.hp[data-h]:not(:disabled)'); if (!b) return;
        kbFocus = true; pick(+b.dataset.h);
      });
    }
  }

  // a new game: the short rules the first time a mode is played
  function onNew() { if (v() && !Modes.seen(v())) Modes.how(v(), 'Play'); }

  // the phone line under the board and the Options list when a finished game of a mode is opened from My Games (no engine review here)
  const slim = () => `<span class="sub"><b>${title()}</b>, step through it with Back and Forward</span>`;
  function rvOptions() {
    gbList('Options', 'rvmopt', gbRow({ o: 'flip' }, 'refresh-cw', 'Flip board') + gbRow({ o: 'pgn' }, 'clipboard', 'Copy PGN / FEN') + gbRow({ o: 'moves' }, 'list', 'All moves') +
      gbRow({ o: 'how' }, 'book-open', 'How it works') + gbSound() + gbRow({ o: 'list' }, 'arrow-left', 'Back to game list'), (o) => {
      closeModal();
      if (o === 'flip') { flipped = !flipped; render(); } else if (o === 'pgn') openShare(); else if (o === 'moves') openMoveList();
      else if (o === 'how') Modes.how(v()); else if (o === 'list') location.href = 'history.html';
      return true;
    });
  }

  root.GameModes = {
    on: () => !!v(), title, after, bar, setup, onNew, slim, rvOptions,
    silent: () => !!v(), // coach-ui.js: the coach only knows standard chess
    whyUnrated: () => title() + ' game',
    endLine: () => (cfg.mode === 'bot' ? `<div class="sub mtop6">${title()} games do not change your rating.</div>` : ''),
    botState: (s) => s,
  };
})(window);
