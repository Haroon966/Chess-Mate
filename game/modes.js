// modes.js: the game modes a player can choose (names, one-sentence explanations, rules in short) and the two screens built from them:
// the "Game mode" list on Play and Two players, and the "How it works" dialog. The rules themselves are in variants.js.
// Browser global `Modes`; node: require('./modes.js') for the data.
(function (root) {
  'use strict';
  // a small board picture for "How it works" (6 x 4 squares): pieces as [file, rank from the top, name], marked squares, one path
  const pic = (pieces, marks, arrow) => {
    let h = '';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) h += `<rect x="${c * 40}" y="${r * 40}" width="40" height="40" class="${(r + c) % 2 ? 'ml' : 'md'}"/>`;
    (marks || []).forEach(([c, r, k]) => { h += k === 'dark' ? `<rect x="${c * 40}" y="${r * 40}" width="40" height="40" class="mh"/>` : `<rect x="${c * 40 + 3}" y="${r * 40 + 3}" width="34" height="34" class="mm"/>`; });
    if (arrow) { const [a, b, c, d] = arrow.map((v) => v * 40 + 20); h += `<path class="ma" d="M${a} ${b}L${c} ${d}"/>`; }
    pieces.forEach(([c, r, p]) => { h += `<image href="pieces/${p}.png" x="${c * 40 + 5}" y="${r * 40 + 4}" width="30" height="32"/>`; });
    return `<svg class="howpic" viewBox="0 0 240 160" aria-hidden="true" focusable="false">${h}</svg>`;
  };
  const LIST = [
    { id: '', name: 'Standard', line: 'Normal chess: checkmate the other king to win.' },
    { id: 'koth', name: 'King of the hill', line: 'Win by checkmate, or by walking your king to one of the four middle squares.',
      pic: () => pic([[1, 3, 'white_king'], [4, 0, 'black_king']], [[2, 1], [3, 1], [2, 2], [3, 2]], [1, 3, 2, 2]),
      how: ['All the normal rules of chess apply, and checkmate still wins.', 'You also win at once when your king reaches d4, e4, d5 or e5. These four squares have a thin frame on the board.',
        'Your king may not step into check to get there.', 'The fewer pieces are left, the easier the walk. Watch the other king too.'] },
    { id: 'zh', name: 'Crazyhouse', line: 'Pieces you capture become yours, and you can drop them back on the board.',
      pic: () => pic([[4, 0, 'black_king'], [3, 1, 'black_pawn'], [4, 1, 'black_pawn'], [1, 3, 'white_knight']], [[2, 1]], [1, 3, 2, 1]),
      how: ['A piece you capture changes colour and goes to your hand, the row beside the board.', 'Instead of moving, you may drop a piece from your hand on any empty square: tap it, then tap the square, or drag it there. A drop may block a check or give mate.',
        'Pawns cannot be dropped on the first or last rank.', 'A promoted piece turns back into a pawn when it is captured.', 'Checkmate wins, but it only counts if no drop can stop it.'] },
    { id: 'fog', name: 'Fog of war', line: 'You see only the squares your pieces can move to. Win by taking the king.',
      pic: () => pic([[0, 3, 'white_king'], [2, 3, 'white_rook'], [2, 0, 'black_knight'], [1, 2, 'white_pawn']], [[0, 0, 'dark'], [3, 0, 'dark'], [4, 0, 'dark'], [5, 0, 'dark'], [0, 1, 'dark'], [3, 1, 'dark'], [4, 1, 'dark'], [5, 1, 'dark'], [3, 2, 'dark'], [4, 2, 'dark'], [5, 2, 'dark']]),
      how: ['You see your own pieces and the squares they can move to. All other squares are dark.', 'Take the other king to win. There is no check and no warning, so a king may also castle or step into danger.',
        'A pawn sees a diagonal square only when it can capture there, and never the piece that blocks it.', 'The other player\'s moves show as ? in the move list. When you lose a piece you see where.',
        'Moves cannot be taken back. The whole board is shown after the game.'] },
  ];
  const get = (id) => LIST.find((m) => m.id === (id || '')) || LIST[0];
  const name = (id) => get(id).name;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------------------------------------------------------- the choice, remembered separately for bots ('chessMode') and two players ('chessModeTwo')
  const saved = (key) => get(root.Store ? root.Store.get(key) : '').id;
  const rowHtml = (id, cur) => `<button type="button" class="bkrowbtn" id="${id}"><span class="bklbl">Game mode</span><span class="bkval">${esc(name(cur))}</span></button>`;
  function screenHtml(UI, cur, back) {
    const row = (m) => `<li class="ckrow${m.id === cur ? ' on' : ''}"><label><input type="radio" name="gmode" value="${m.id}"${m.id === cur ? ' checked' : ''}><span class="cklab"><b>${esc(m.name)}</b><small>${esc(m.line)}</small></span><i class="ckradio" aria-hidden="true"></i></label></li>`;
    return `<div class="ckscreen" id="modelist">${UI.head('Game mode', back)}
<ul class="cklist" role="radiogroup" aria-label="Game mode">${LIST.map(row).join('')}</ul>
${cur ? `<button type="button" class="ckpill mhow" data-how="${cur}">How ${esc(name(cur))} works</button><p class="ckhint">Only Standard games against bots change your rating.</p>` : ''}
<div class="ckfoot"><button type="button" class="ckgo" data-act="${back}">Done</button></div></div>`;
  }

  // ---------------------------------------------------------------- "How it works"
  const howHtml = (m) => `<div class="howbody">${m.pic ? m.pic() : ''}<ul>${m.how.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
  const SEEN = 'chessModesSeen';
  const seen = (id) => { const s = root.Store ? root.Store.getJSON(SEEN, {}) : {}; return !!(s && s[id]); };
  function how(id, btn, done) {
    const m = get(id); if (!m.how) return;
    if (root.Store) root.Store.setJSON(SEEN, Object.assign({}, root.Store.getJSON(SEEN, {}), { [m.id]: 1 }));
    const o = { title: esc(m.name), kind: 'howto', html: howHtml(m), buttons: [{ text: btn || 'Close', cls: 'primary', fn: done }] };
    if (typeof root.modal === 'function') root.modal(o); else dialog(o); // app.js has the dialog on the board pages
    document.querySelectorAll('#modal, #modal .mcard, #modal .mbody').forEach((e) => { e.scrollTop = 0; }); // the focused button is at the end: start reading at the top
  }
  function dialog(o) { // the same dialog on pages without app.js (Play, Two players)
    const box = document.getElementById('modal'), from = document.activeElement; if (!box) return;
    const close = () => { box.style.display = 'none'; box.innerHTML = ''; box.onclick = box.onkeydown = null; if (from && from.focus && document.contains(from)) from.focus(); };
    box.innerHTML = `<div class="mcard" role="dialog" aria-modal="true" aria-labelledby="mtitleId"><div class="mtitle" id="mtitleId">${o.title}</div><div class="mbody">${o.html}</div><div class="mbtns"><button type="button" class="primary">${esc(o.buttons[0].text)}</button></div></div>`;
    box.style.display = 'flex'; const b = box.querySelector('button'); b.onclick = close; b.focus();
    box.onclick = (e) => { if (e.target === box) close(); };
    box.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'Tab') { e.preventDefault(); b.focus(); } };
  }

  const api = { LIST, get, name, saved, rowHtml, screenHtml, how, seen };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Modes = api;
})(typeof window !== 'undefined' ? window : globalThis);
