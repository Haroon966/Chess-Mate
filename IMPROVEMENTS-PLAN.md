# Improvements batch (2026-12-08): plan, ownership and shared contracts

Vanilla-JS PWA at `game/` (no build step, no frameworks, offline-first, GitHub Pages). Everything new must work offline after
first load, keep relative URLs, pass `node game/scripts/build.js --check` and every `game/test_*.js` / `game/coach/test_*.js`.
Icons: global `Icon(name, cls?, label?)` (game/icons.js, Lucide; `<i data-lc="name"></i>` in static HTML). Don't edit icons.js —
ask the integrator for new names. Escape every dynamic string. Mobile-first (360–430 px) and keyboard accessible.
New pages copy the head of `game/history.html` (PWA head tags are enforced by build.js) and load `icons.js` before `shell.js`.
Don't commit. Unrelated uncommitted user edits exist: surgical edits only in shared files.
Restore point: /tmp/claude-1000/s/015941979528/scratchpad/chess-checkpoint-pre-improvements.tgz

## Items and owners
| # | Item | Agent | Owns |
|---|---|---|---|
| 1 | Save finished analyses (instant re-open) | R (review) | NEW `analysis-store.js` + `test_analysis_store.js`, `review-ui.js`, review parts of `app.js` |
| 7 | Full-screen analysis summary on phones | R | `review-ui.js`, review section of `app.css` |
| 8 | Animations: badge pop on square, accuracy count-up, celebration on Brilliant / win | R | same |
| 12 | Share card button in the summary (calls `ShareCard.open`) | R (button) / E (card) | |
| 2 | "My Mistakes" trainer (your past errors as puzzles) | M | NEW `mistakes.html`, `mistakes.js`, `mistakes.css`, `test_mistakes.js` |
| 3 | Weakness report (openings, phases, time class, blunder rate) | I (insights) | NEW `insights.html`, `insights.js`, `insights.css`, `insights-core.js`, `test_insights.js` |
| 4 | Batch analysis ("analyse my last N games") | I | same (uses review-pool.js + review-core.js + analysis-store.js) |
| 11 | Progress charts (accuracy trend, chess.com rating history) | I | same |
| 6 | Own board colour palettes (the default must NOT be chess.com's green #769656/#eeeed2) | T (theme) | `shell.js` THEMES, `app.css` tokens, `puzzles.css`, `coach/coach.css` colours, Settings section in `pages.js` |
| 9 | Light theme (Settings: Dark / Light / System) | T | `app.css`, `pages.css`, `import.css`, `puzzles.css`, `coach/coach.css`, NEW `theme.js` (loaded in head of every page; Settings UI in pages.js settings()) |
| 10 | Daily goal + streak on Home | E (engagement) | NEW `goals.js` + `test_goals.js` (renders into `<div id="dailyGoal">` already placed in pages.js home()), one-line hooks |
| 12 | Share card image (canvas → PNG, Web Share API / download) | E | NEW `share-card.js` |
| 5 | Lichess: username lookup + game list | L | NEW `lichess.js` + `test_lichess.js`, `import-page.js`, `import.css`, `import.html` |
| 13 | Better install experience | P (PWA) | `pwa.js`, `manifest.webmanifest`, NEW `icons/screens/*` |
| 14 | Urdu interface | phase 2, after the rest | i18n across files |

Script tags for NEW files in existing pages are added by the integrator unless your row owns that page.
Nav entries `insights` (insights.html) and `mistakes` (mistakes.html) already exist in shell.js.

## Contract A — AnalysisStore (agent R writes it; I, M, E read it)
`game/analysis-store.js`, UMD, global `AnalysisStore`, `require('./analysis-store.js')` in node (in-memory fallback when no localStorage).
Storage: one localStorage key per game `chessAna:<gid>` + index key `chessAnaIdx` (array of {gid, t}); keep newest 40; on quota
error evict oldest and retry; never throw.
```
AnalysisStore.save(entry) / get(gid) / list() -> entries newest first (WITHOUT `pack`, cheap) / remove(gid) / clear()
AnalysisStore.packRes(res) / unpackRes(packed)      // move rvPackRes/rvUnpackRes here (review-ui.js then uses these)
AnalysisStore.build({ gid, rec, states, mv, res, rc, you, lvl, engine, deep }) -> entry   // pure; rc = ReviewCore.build(...) result
entry = {
  v:1, gid, t (analysed ms), date (game ms), you:'w'|'b'|null, mode:'bot'|'two'|'import', src:'chess.com'|'lichess'|'pgn'|'local',
  opp, oppElo, youElo, result:'1-0'|'0-1'|'1/2-1/2'|'*', outcome:'win'|'loss'|'draw'|null, timeClass|null, tcText|null, opening|null,
  lvl, engine:'stockfish'|'builtin', deep:bool, n (plies),
  acc:{w,b}, accYou, accOpp, perfYou,
  phase:{ w:{opening,middlegame,endgame}, b:{...} },          // % or null
  counts:{ w:{brilliant,great,best,excellent,good,book,inacc,mistake,blunder,miss}, b:{...} },
  cls:[per played move: class string],
  mist:[{ i, fen (position BEFORE the move), side, played (SAN), best (SAN), bestUci ('e2e4'/'e7e8q'), kind:'inacc'|'mistake'|'blunder'|'miss', loss (win-% lost), phase }],
  pack:{ l, d, e, n, r:[packed res per position] }          // enough for review-ui.js to restore the full review instantly
}
```
`gid` = the Store.history record id (own games and imports). Emit `window.dispatchEvent(new CustomEvent('chess:analysis', {detail:{gid}}))` after saving.

## Contract B — goal events (E listens; R, M and others emit)
`window.dispatchEvent(new CustomEvent('chess:goal', { detail: { kind } }))`, kind ∈ `analysis` | `puzzle` | `mistake` | `game` | `lesson`.
E also derives counts from storage where possible, so a missed event is not fatal.

## Contract C — ShareCard (E writes; R calls)
`ShareCard.open({ title, white, black, result, outcome, accYou, accOpp, counts:{brilliant,...} (your side), best: {san, kind}|null, date, src })`
→ shows a modal with a rendered PNG (canvas, 1080x1350), buttons Share (navigator.share with file) / Download / Close. No network.
Must not use chess.com branding; label the source as text only.

# Consistency batch (2026-12-08, round 2)
Rule for every agent: **no feature may be removed.** Before changing a screen, write down every button/action/setting on it; after the change,
each must still be reachable (it may move into an Options sheet). Keep element ids that tests, coach-ui.js or other scripts use.

| # | Item | Agent | Owns |
|---|---|---|---|
| 1 | Bot setup uses the Time-controls list look (radio rows, sticky Start, resume card on top) | K (clock agent) | `pages.js` play() + two-player setup, `clock-page.js`, `clock.css`, `two-player.html`, clock section of `app.js` |
| 2, 3, 7 | One bottom bar on game screens (bot / friend / analysis / analyze.html); analyze.html gets the phone review layout; modals as bottom sheets on phones | A (board) | `app.js` (not the clock section), `review-ui.js`, `explore-core.js`, `app.css`, `shell.js` board part, `game.html`, `analyze.html`, `legacy.html` |
| 2, 5 | Trainers (Puzzles, My Mistakes, Lessons): the same bottom bar + one status banner + one result sheet | B (trainers) | `puzzles*.js/.css/.html`, `mistakes*.js/.css/.html`, `coach/*`, `learn.html` |
| 4, 6, 8, 10 + clock times | Shared game row (history / import / insights), Settings in list rows, one page header style, shared empty/loading states, keep `[%clk]` in imported PGNs | C (pages) | `pages.js` (not play()/two-player setup), `pages.css`, `history.html`, `review-history.js`, `import*.js/.css/.html`, `insights*.js/.css`, `train-page.js`, `home.js`, `goals.js`, `shell.js` non-board part, `chesscom.js`, `lichess.js` + their tests |
| 9 | No hard-coded colours (light theme) | every agent in its own files; integrator does a final sweep | |

## Contract D — ui-kit.css (integrator wrote it; loaded last on every page)
Classes: `.bbar` + `.bbar-btn` + `.bbar-main` (bottom action bar, 4 slots: `<button class="bbar-btn"><i>${Icon(..)}</i><span>Label</span></button>`),
`.uilist` / `.uilist-h` / `.uirow` (`.uirow-t`, `.uirow-s`, `.uirow-v`, `.uiradio`, `.uiswitch`, `[aria-checked]`), `.uihead` (+ `.uihead-b`),
`.uiempty`, `.uispin`, `.uibanner` (`.ok`/`.bad`), `.uisheet`, `.uistart`. Use these instead of new one-off styles; page CSS may add layout only.
Don't edit ui-kit.css: ask the integrator (or add a clearly-marked override in your own CSS and report it).
Bar slots: game = Options | Takeback | Back | Forward; analysis = Options | Review (main) | Back | Forward; trainers = Options | Hint (main) | Back | Forward
(where Back/Forward make no sense in a trainer, use the closest real action, e.g. Retry / Next, and report it).
