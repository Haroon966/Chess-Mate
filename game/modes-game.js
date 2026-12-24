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
    on: () => !!v(), title, after, onNew, slim, rvOptions,
    silent: () => !!v(), // coach-ui.js: the coach only knows standard chess
    whyUnrated: () => title() + ' game',
    endLine: () => (cfg.mode === 'bot' ? `<div class="sub mtop6">${title()} games do not change your rating.</div>` : ''),
    botState: (s) => s,
  };
})(window);
