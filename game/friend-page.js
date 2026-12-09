// friend-page.js: Play -> Friend setup (two-player.html). Same time-control list and custom-time editor as the chess clock
// (clock-ui.js), plus "No clock" and the resume card for an unfinished pass-and-play game. Start opens game.html?new=two&tc=<key>
// (ClockCore.keyOf: '3+2' for plain controls, 'x:...' for custom ones, which app.js's game clock understands).
(function () {
  'use strict';
  const root = document.getElementById('pgRoot'), C = window.ClockCore, UI = window.ClockUI;
  if (!root || !C || !UI || !window.Store) return;
  const { I, esc } = UI;
  const raw = Store.getJSON('chessClockV2', null), oldTc = Store.get('chessTcTwo');
  function resume() {
    const d = Store.getJSON('chessGameV1', null);
    if (!(d && d.v === 1 && !d.ana && !d.result && d.mode === 'two' && Array.isArray(d.moves) && d.moves.length)) return '';
    const tc = d.tc ? C.fromKey(d.tc) : null;
    return `<div class="resumebar" id="tresume"><span>${I('users')} Game in progress · Move ${Math.floor(d.moves.length / 2) + 1} · ${esc(tc ? tc.name : 'No clock')}</span><a href="game.html?mode=two">Resume</a></div>`;
  }
  const U = UI.mount({
    root, selKey: 'selFriend', title: 'Play a friend', back: '', noClock: true, startLabel: 'Start game', playerHint: ['White', 'Black'],
    above: () => `${resume()}<p class="ckintro">Pass and play on this device. White moves first. Pick a time control or play without a clock.</p>`,
    onStart: (c) => { try { if (window.sfx) window.sfx('start'); } catch (e) {} location.href = 'game.html?new=two&tc=' + encodeURIComponent(c ? C.keyOf(c) : 'none'); },
  });
  // first visit since the list became shared: carry over the old Friend selection (chessTcTwo, e.g. '3+2')
  if (!raw || raw.selFriend === undefined) { const id = oldTc && oldTc !== 'none' ? C.idOfKey(U.S, oldTc) : null; U.S.selFriend = id || 'none'; U.save(); }
  U.show('list');
  document.documentElement.dataset.ready = 'two';
})();
