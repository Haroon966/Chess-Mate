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
    return `<div class="resumebar" id="tresume"><span>${I('users')} ${d.variant ? esc(Modes.name(d.variant)) + ' game' : 'Game'} in progress, Move ${Math.floor(d.moves.length / 2) + 1}, ${esc(tc ? tc.name : 'No clock')}</span><a href="game.html?mode=two">Resume</a></div>`;
  }
  const U = UI.mount({
    root, selKey: 'selFriend', title: 'Play a friend', back: '', noClock: true, startLabel: 'Start game', playerHint: ['White', 'Black'],
    above: () => `${resume()}<p class="ckintro">Pass and play on this device. White moves first. Pick a time control or play without a clock.</p><ul class="cklist ckone"><li>${Modes.rowHtml('ckMode', Modes.saved('chessModeTwo'))}</li></ul>`,
    // game modes (modes.js)
    views: { modes: () => { root.innerHTML = Modes.screenHtml(UI, Modes.saved('chessModeTwo'), 'list'); } },
    onAction: (t) => { if (t.id === 'ckMode') { U.show('modes'); return true; } if (t.dataset.how) { Modes.how(t.dataset.how); return true; } return false; },
    onChange: (t) => { if (t.name !== 'gmode') return false; Store.set('chessModeTwo', t.value); U.show('modes'); root.querySelector('input:checked').focus(); return true; },
    onStart: (c) => { try { if (window.sfx) window.sfx('start'); } catch (e) {} location.href = 'game.html?new=two&tc=' + encodeURIComponent(c ? C.keyOf(c) : 'none') + (Modes.saved('chessModeTwo') ? '&variant=' + Modes.saved('chessModeTwo') : ''); },
  });
  // first visit since the list became shared: carry over the old Friend selection (chessTcTwo, e.g. '3+2')
  if (!raw || raw.selFriend === undefined) { const id = oldTc && oldTc !== 'none' ? C.idOfKey(U.S, oldTc) : null; U.S.selFriend = id || 'none'; U.save(); }
  U.show('list');
  document.documentElement.dataset.ready = 'two';
})();
