// bot-page.js: Play -> Bots setup (play.html), in the same list style as the clock / Friend time-control screens (clock-ui.js):
// resume card, opponents as radio rows, "You play" (White / Random / Black) and "Time control" rows, one big Start button.
// The time-control row opens the shared time-control list (presets + custom times saved in 'chessClockV2', selection S.selBot).
// Stored as before: chessBot, chessColor, chessTc (the game key, e.g. '5+0' or a custom 'x:...'). The Simple mode switch writes chessSettings.simple.
(function (root) {
  'use strict';
  function mount(el) {
    const C = root.ClockCore, UI = root.ClockUI, BOTS = root.BOTS || [], PERS = root.PERSONAS || []; // PERSONAS: personality bots (personas.js)
    if (!el || !C || !UI || !BOTS.length) return false;
    const { I, esc, head, toggle } = UI;
    const AV = (b, c) => (window.avatarHtml ? window.avatarHtml(b, c) : (b && b.avatar) || ''); // bot portrait <img> (bots.js) or the emoji
    let selBot = Store.get('chessBot'), selColor = Store.get('chessColor') || 'w';
    // rating.js: your rating and the suggested opponent (the bot whose rating is nearest yours, one small step up)
    let rt = null, sug = null; try { if (root.Rating) { rt = Rating.state(); sug = rt.n ? Rating.suggest(rt) : null; } } catch (e) {}
    // "Your match" (personas.js): the strength for the next game and why (rating.js). Stored as 'match'; the link carries the strength.
    let mt = null, mb = null; try { if (root.Rating && root.Rating.match && root.MatchBot) { mt = Rating.match(rt); mb = root.MatchBot.bot(mt.level); } } catch (e) {}
    const botOf = (id) => (id === 'match' ? mb : (root.botById ? root.botById(id) : BOTS.find((b) => b.id === id)) || null);
    if (/^match/.test(selBot || '')) selBot = 'match';
    if (!botOf(selBot)) selBot = mb ? 'match' : (sug || BOTS[2] || BOTS[0]).id;
    if (!['w', 'r', 'b'].includes(selColor)) selColor = 'w';
    const sfx = (k) => { try { if (root.sfx) root.sfx(k); } catch (e) {} };

    const U = UI.mount({
      root: el, selKey: 'selBot', title: 'Time control', back: 'bots', noClock: true, startLabel: 'Done',
      onStart: () => U.show('bots'),
      onShow: (v) => { if (v === 'bots') { renderBots(); return false; } return true; },
      onAction: (t) => { if (t.dataset.act === 'bots') { U.show('bots'); return true; } if (t.id === 'bkTc') { U.show('list'); return true; } if (t.id === 'bkMode') { U.show('modes'); return true; } if (t.dataset.how) { Modes.how(t.dataset.how); return true; } return false; },
      views: { modes: () => { el.innerHTML = Modes.screenHtml(UI, Modes.saved('chessMode'), 'bots'); } }, // game modes (modes.js)
      onChange: (t) => {
        if (t.name === 'bkbot') { selBot = t.value; Store.set('chessBot', selBot); sfx('pick'); renderBots(true); return true; }
        if (t.name === 'gmode') { Store.set('chessMode', t.value); sfx('pick'); U.show('modes'); el.querySelector('input:checked').focus(); return true; }
        if (t.id === 'bkSimple') { setSimple(t.checked); sfx('pick'); return true; }
        if (t.name === 'bkcol') { selColor = t.value; Store.set('chessColor', selColor); renderBots(true); return true; }
        return false;
      },
    });
    // first visit since bots shared the time-control list: carry over the old chip choice (chessTc, default 5 min)
    if (U.S.selBot === undefined) { const old = Store.get('chessTc') || '5+0'; U.S.selBot = old === 'none' ? 'none' : C.idOfKey(U.S, old) || 'p5'; U.save(); }

    // Simple mode: the same switch as Settings (chessSettings.simple; app.js shows the simpler game screen)
    const simpleOn = () => { const s = Store.getJSON('chessSettings', {}); return !!(s && s.simple); };
    function setSimple(on) { const s = Store.getJSON('chessSettings', {}) || {}; s.simple = !!on; Store.setJSON('chessSettings', s); }

    function resume() {
      const d = Store.getJSON('chessGameV1', null);
      if (!(d && d.v === 1 && !d.ana && !d.result && d.mode === 'bot' && Array.isArray(d.moves) && d.moves.length)) return '';
      const b = botOf(d.bot); if (!b) return '';
      const tc = d.tc ? C.fromKey(d.tc) : null;
      return `<div class="resumebar"><span>${AV(b, 'in')} ${d.variant ? esc(Modes.name(d.variant)) + ' game' : 'Game'} in progress vs ${esc(b.name)}, Move ${Math.floor(d.moves.length / 2) + 1}, ${esc(tc ? tc.name : 'No clock')}</span><a href="game.html?mode=bot" id="resumeBtn">Resume</a></div>`;
    }
    function renderBots(keepFocus) {
      const b = botOf(selBot), tc = U.selected(), key = tc ? C.keyOf(tc) : 'none';
      Store.set('chessTc', key);
      const mode = Modes.saved('chessMode');
      const focusName = keepFocus && document.activeElement && document.activeElement.name;
      const href = `game.html?new=bot&bot=${encodeURIComponent(b.id)}&color=${selColor}&tc=${encodeURIComponent(key)}${mode ? '&variant=' + mode : ''}`;
      const botRow = (x) => `<li class="ckrow bkrow${x.id === selBot ? ' on' : ''}"><label><input type="radio" name="bkbot" value="${esc(x.id)}" data-id="${esc(x.id)}"${x.id === selBot ? ' checked' : ''}>` +
        `<span class="bkav" style="background:${x.color}" aria-hidden="true">${AV(x)}</span><span class="cklab"><b>${esc(x.name)}${sug && x.id === sug.id ? '<span class="rtbadge">Suggested</span>' : ''}${x.tag ? `<span class="bktag">${esc(x.tag)}</span>` : ''}</b><small>${esc(x.bio)}</small>${x.id === selBot && x.plus ? `<span class="bkmore"><span><b>Opens with</b> ${esc(x.opens)}</span><span><b>Strong side</b> ${esc(x.plus)}</span><span><b>Weak side</b> ${esc(x.minus)}</span></span>` : ''}</span>` +
        `<span class="bkelo" aria-label="rating ${x.elo}">${x.elo}</span><i class="ckradio" aria-hidden="true"></i></label></li>`;
      const matchRow = mb ? `<ul class="cklist" id="mgrid" role="radiogroup" aria-label="Opponent at your level">${botRow(Object.assign({}, mb, { id: 'match', bio: mt.why }))}</ul>
<p class="bkpersi bkfix">The strength is set before each game and stays the same until it ends.</p>` : '';
      const col = (k, t, ic) => `<label class="bkseg${selColor === k ? ' on' : ''}"><input type="radio" name="bkcol" value="${k}"${selColor === k ? ' checked' : ''}>${ic}<span>${t}</span></label>`;
      el.innerHTML = `<div class="ckscreen ckwide" id="botpage">${head('Play with Bots', '')}
<div id="resume">${resume()}</div>
${rt && rt.n ? `<div class="rtme" id="rtMe">${I('trending-up')}<span><b>${esc(Rating.fmt(rt))}</b> <small>your rating, ${rt.w} won, ${rt.d} drawn, ${rt.l} lost${rt.n < Rating.PROV ? ', provisional' : ''}</small></span></div>` : ''}
<p class="ckintro">${rt && rt.n ? 'Every finished bot game moves your rating: beat stronger bots to climb faster.' : 'Pick an opponent. Ratings are approximate. Finish a game to get your own rating.'}</p>
<div class="bkmodes"><a class="ckpill" href="puzzles.html">${I('puzzle')} Puzzles</a><a class="ckpill" href="two-player.html">${I('users')} Two players</a></div>
<div class="playwrap bkcols"><div id="botLeft"><div class="ckh2" role="heading" aria-level="2">Opponent</div>
${matchRow}<ul class="cklist" id="bgrid" role="radiogroup" aria-label="Opponent">${BOTS.map(botRow).join('')}</ul>
${PERS.length ? `<div class="ckh2" role="heading" aria-level="2" id="bkpersh">Personalities</div><p class="bkpersi">Bots with a playing style: attackers, defenders, gambiteers and more.</p>
<ul class="cklist" id="pgrid" role="radiogroup" aria-labelledby="bkpersh">${PERS.map(botRow).join('')}</ul>` : ''}</div>
<div id="bsetup" class="bkset"><div class="bkcard"><span class="bkav lg" style="background:${b.color}" aria-hidden="true">${AV(b)}</span><div><b>${esc(b.name)}</b><span class="bkr">Rating ≈ ${b.elo}${b.tag ? `, ${esc(b.tag)}` : ''}</span></div><p>${esc(b.match ? mt.why : b.bio)}</p></div>
<div class="bkgame"><div class="ckh2" role="heading" aria-level="2">Game</div>
<ul class="cklist"><li class="bkcolrow"><span class="bklbl" id="bkcoll">Play as</span><div class="bksegs" role="radiogroup" aria-labelledby="bkcoll">${col('w', 'White', '♔')}${col('r', 'Random', I('dices'))}${col('b', 'Black', '♚')}</div></li>
<li><button type="button" class="bkrowbtn" id="bkTc"><span class="bklbl">Time control</span><span class="bkval">${esc(tc ? tc.name : 'No clock')}</span></button></li>
<li>${Modes.rowHtml('bkMode', mode)}</li></ul></div>
<div class="ckfoot"><div class="bksimple">${toggle('bkSimple', 'Simple mode', simpleOn(), 'Fewer buttons and no engine bar')}</div><a class="ckgo" id="goBtn" href="${href}">${I('play')} Play ${esc(b.match ? 'your match' : b.name.split(' ')[0])}</a></div></div></div></div>`;
      if (focusName) { const f = el.querySelector(`input[name="${focusName}"]:checked`); if (f) f.focus(); }
      else if (!keepFocus) { scrollTo(0, 0); }
    }
    el.addEventListener('click', (e) => { if (e.target.closest('#goBtn')) sfx('start'); });
    U.show('bots');
    return true;
  }
  root.BotPage = { mount };
})(window);
