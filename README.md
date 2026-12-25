# Chess Coach

A static, installable chess game with spoken AI coaches. It is plain HTML/JS/CSS (no bundler or transpiler; develop straight from the source tree), runs entirely in the browser, and works offline as a PWA. Hosted on GitHub Pages it needs no backend.

[![Chess Mate demo video](assets/chess-mate-brag.jpg)](assets/chess-mate-brag.mp4)

*22-second demo (click to play). Voiceover generated locally with the Kokoro TTS model.*

The game lives in `game/`. `tts/` holds the offline tooling that generated the coach voices.

## Features
- Play against bots of different strengths, or pass-and-play with two players. Every bot has its own openings, a strong side and a weak side, shown on the Play page (see "How the bots play").
- "Your match": a bot whose strength follows your rated results in small steps. It is set before a game, shown with the reason, and never changes during the game.
- Own chess engine and bot (runs in a Web Worker), game review / analysis.
- Your own rating from bot games (Elo, provisional for the first 10 games), shown after every game, on Home, Play (with a suggested next bot) and as a chart in Insights; reset it in Settings. Only fair games count: games with a takeback, hint or engine analysis, custom start positions and aborted games (no move of yours) are unrated, and leaving a bot game in progress for a new one counts as a loss.
- Six personality bots (Attacker, Defender, Gambiteer, Simplifier, Pawn pusher, Trapper) in their own section of Play; each style changes how the engine plays (`personas.js`, style terms in `bot.js`).
- Opening practice (`openings.html`): 12 openings with explained lines, learn and practice modes, spaced-repetition reviews and your own saved lines.
- Endgame practice (`endgames.html`): 12 drills from basic mates to Lucena/Philidor against the engine, with stars and hints.
- Scan a board (Analysis board): photograph a physical board, correct what was read wrongly, and Stockfish shows the best move. The photo stays on the device; see "Scan a board".
- Lessons and an AI coach with four voices (Ali, Zeeshan, Shoaib, Sameer), with captions. Against bots every legal move is played at once. By default the coach speaks up only after a mistake, a blunder or a missed checkmate (with Take back and Show better move), after an illegal try and at the end of the game. Settings, or the coach sheet during a game, has **Coach comments**: Only big mistakes, More comments, None. Hints appear only when Hint is pressed. Greetings are text only (the replay button speaks them).
- Resume your last game, history, settings, backup/restore.
- Installable on Android and iOS; works offline after the first visit; optional offline voice download.

## Phone layout
The app is designed for phones first (tested at 360×640, 390×844, 430×932 and landscape by `game/scripts/test-mobile.js`; `NODE_PATH=$(npm root -g) node game/scripts/test-mobile-flows.js [--size 390x844] [--only game,puzzles] [--perf]` does every task with touch, Back button and reloads):
- Bottom tab bar: **Home, Play, Practice, Learn, Review**. Play and Review have a sub-tab row at the top of their pages (Play = Bots, Friend, Clock; Review = Games, Insights, Import, Analysis board). Puzzles, My mistakes, Openings and Endgames are opened from Practice, and their back button returns there. Settings and About are not a tab: on phones they open from the settings button in the Home header. Desktop shows the same sections in a sidebar.
- Home shows one next step with one button, your latest three games and today's goal. Everything else is in the tab bar.
- Practice shows what to practise now with one button, and a plain list of everything there is to practise.
- The game, puzzles and running chess clock are full screen; every tap target is at least 44 px; safe areas (notches) are respected.
- Game mode (on Play and Two players): Standard, King of the hill, Crazyhouse or Fog of war. The rules are in `game/variants.js`, the bots for these modes in `game/variant-bot.js`; run `node build-worker.js` in `game/` after changing them. Tests: `node test_variants.js` and `node game/scripts/test-modes.js`.

## The next step
`game/next-step.js` picks the one thing Home and Practice suggest. The rules are fixed, pure and tested (`game/test_next_step.js`); the first one that applies wins.

Home:
1. An unfinished game: continue it.
2. Mistakes from reviewed games are due: practise them. At most one session of 10 positions a day is suggested, and a position answered today is not suggested again before tomorrow.
3. A finished game has no review: review it. The newest game is always suggested; an older one only on a day without a review.
4. No finished game yet: play a first game. The bot ("Your match" at its starting strength) and the link are in one constant, `FIRST_GAME`.
5. Today's puzzle is not solved: solve it.
6. A lesson is left: open the next one.
7. Nothing is waiting: play another game.

Practice: due mistakes, then missed tactics, then puzzles for the weakest phase of your games according to Insights (until 3 puzzles are solved that day), then the daily puzzle, then puzzles at your level.

`weeklyLine()` in `pages.js` adds one sentence about the player's week that links to Insights (`WeeklyCore.sentence()`). When there is nothing to say it is `null` and Home shows no line.

## Design rules
The visual system lives in `game/vis/` (tokens, type scale, spacing, themes) and `game/app.css` `:root`; `game/vis/rules.css` is loaded last on every page and enforces the house rules below. `scripts/lint-rules.js` fails the build when one is broken.
- **One hue per colour family.** Every shade of a colour (the neutrals, the green accent, gold, red, the move-class colours, each board's two squares) shares one OKLCH hue; only lightness and chroma change. `scripts/hues.js` lists the families and snaps stray shades (`--fix`).
- **Light theme:** white cards on a light grey page, no cream.
- **Gradients are eased**, never plain two-stop linear fades: smoothstep stops mixed in OKLab, with the plain gradient kept first as a fallback. No radial glows or blobs.
- **Shadows on coloured surfaces are tinted** with that surface's hue (`--shadow-accent`, `--shadow-gold`, `--shadow-danger`, `--shadow-neutral` in `rules.css`).
- **Motion at 24 fps or better:** animations and transitions only touch `transform` and `opacity` (the eval bar, progress bars and the home demo board scale and translate instead of resizing). Nothing pulses; the only endless animations are spinners, the coach's speaking bars and a few small bobbing icons (the list is `LOOP_OK` in `lint-rules.js`).
- **Page heights use `svh`** (`--vh100`), so mobile pages do not jump when the browser bars hide or show.
- **Nothing scrolls sideways** (`body{overflow-x:clip}`, long words wrap); `scripts/test-mobile.js` checks every page at phone sizes.
- **Button text never wraps**; a row of buttons wraps whole buttons instead. Descriptions inside row or card buttons may wrap.
- **The focus ring is never removed:** `:focus-visible` always gets a 2 px outline; components only pick its colour and offset.
- **Urgency is said in words**, not only in red: under 10 seconds both clocks show "Low time"; check is "in check" in the status line plus the `+` badge on the king.
- **Small text is never thin** (no weight under 400; dark-on-light text uses the heavier default smoothing). **Code and other monospaced text uses slashed zeros.**
- **Highlights reach past their text** (`mark`, `.hilite`: padding taken back with a negative margin). **Quote marks hang** outside the text edge (`hanging-punctuation`, or `<span class="hq">“</span>` where unsupported).
- **Fewer alignment lines:** page titles, lead text and section labels share the page edge; labels above a list line up with the rows' content. Section labels are sentence case.
- **Copy:** no arrows on buttons or links, no middle-dot separators (commas instead), no "quiet" / "real". The coach's lines and lessons follow the same rules, and the recording must match the text: after rewording one, record it again (`tts/kokoro_coach.py`), `game/test_coach_audio.js` fails until that is done.
- **Share tags:** every page has a description, Open Graph and Twitter tags and the preview image `icons/og-image.png` (1200x630), written by `scripts/meta.js` from one table. Link previews need absolute URLs, so `SITE` in `meta.js` is the GitHub Pages address; change it there if the site moves.

## Pages (`game/`)
| Page | Purpose |
| --- | --- |
| `index.html` | Home: the next step, latest games, today's goal |
| `practice.html` | Practice: what to practise now, and the list of everything to practise |
| `puzzles.html` | Puzzles: at your level, by theme, daily, rush, missed tactics |
| `mistakes.html` | My mistakes: positions from your reviewed games |
| `insights.html` | Strengths and weaknesses across your games |
| `play.html` | Choose a bot / start a game |
| `game.html` | The board (resume game) |
| `learn.html` | Lessons with the coach |
| `two-player.html` | Local two-player |
| `settings.html` | Settings, coach and voice, data backup/restore, offline voices |
| `history.html` | Past games |
| `openings.html` | Opening practice |
| `endgames.html` | Endgame practice |
| `analyze.html` | Analyze page |
| `import.html` | Analyse my games: import chess.com or Lichess games, a pasted PGN, or a game sent by the camera app |
| `about.html` | About / credits |
| `train.html`, `coach.html` | Only forward old links and bookmarks to `practice.html` and `settings.html#coach` |
| `offline.html`, `404.html` | Offline fallback and GitHub Pages 404 |

All pages share the scripts in `game/` (`app.js`, `engine.js`, `coach/*.js`, ...). Every page includes the PWA tags from `game/scripts/head-snippet.html`; `build.js` fails if one is missing. **Every URL is relative**, so the site works under any subpath.

PWA files: `manifest.webmanifest`, `sw.js` (service worker), `pwa.js` (registration, install prompt, update toast, `window.PWA` API), `icons/`.

## Run locally
The service worker only works on `https://` or `http://localhost`, and `fetch()` of JSON is blocked on `file://`, so use a server:

```sh
cd chess/game
python3 -m http.server 8000
# open http://localhost:8000/
```
To check it behaves under a subpath like GitHub Pages: `cd chess && python3 -m http.server 8000` and open `http://localhost:8000/game/index.html`.

In dev (source tree, no stamped version) the service worker still registers; if you edit files and see stale content, see Troubleshooting. Generate a precache list for local testing with `node game/scripts/build.js --write-manifest`.

## Analyse chess.com and Lichess games
Open **My Games → Import** (`import.html`), choose chess.com or Lichess, type a username (it is saved as a profile card for next time), pick a month and tap a game: it opens on the board in review mode with your colour at the bottom and the review starts by itself, giving the same engine review as your own games (move labels, accuracy, best-move arrows, retry). The **Paste PGN** tab takes a game from any site; a pasted Lichess game link is fetched and analysed directly.
- Free and unlimited: no account, no key, no server. Your browser fetches the games directly from chess.com's (`api.chess.com/pub/...`) and Lichess's (`lichess.org/api/...`) public APIs and the engine runs on your device.
- The username is stored only on this device; imported games are saved in the local history (they are evicted before your own games when the 100-game history is full).
- chess.com's public data can lag a few hours behind live play: if a game you just finished is missing, copy its PGN from chess.com and paste it.
- Variant games (Chess960, bughouse, ...) and games without moves can't be analysed.
- Finished analyses are saved on the device (newest 40), so reopening a game shows its review instantly; they also feed **Insights** and **My mistakes**.
- This app is not affiliated with, endorsed by or sponsored by Chess.com or Lichess.

## Games from the camera app
The camera app opens `import.html#game=<payload>`. The payload is base64url without padding of UTF-8 JSON, and the browser does not send the part after `#` to the server:
```json
{"v":1,"src":"camera","id":"game-2026-01-02T10-42-45","started":"2026-01-02T10:42:45.000","start":"<FEN>","moves":"Nf3 Nc6 d4 Bg5-d7 Nxd7",
 "playedIllegal":[{"ply":4,"piece":"bishop","from":"g5","to":"d7","reason":"Bishops move diagonally.","position":"<FEN after the move>"}],
 "white":"","black":"","result":"*"}
```
- `game/camera-game.js` treats the payload as untrusted: size, version, FENs, every legal move, and every illegal move against its `position`. A payload that fails is not saved, and the page says what is wrong.
- `started` without a time zone is local time. `ply` counts half-moves from 1.
- The game is saved once per `id`. Opening the same `id` again updates that entry; if the moves changed, its old analysis is dropped. The page then asks which side you were, opens the board and offers the analysis.

### Illegal moves that were played on
Such a move is an ordinary move object with `illegal: "<reason>"` (see `illegalMove` in `game/pgn.js`). It is written from square to square: `Bg5-d7`, `Pe2-e5`, `Pd6-d8=Q`, `Ke1-g1,Rh1-f1`. A PGN cannot hold it as a move, so the PGN stops before it and the rest of the game stands in a comment. History, backups, exports and the Paste PGN tab all read that comment, including the one the camera app writes. If it cannot be read, the page says so and offers the first part.
The review gives an illegal move no label and leaves it out of accuracy, mistakes and missed tactics. A move is also not judged when a king could be taken before or after it, because the engines cannot search such a position.

## Game review
`review-ui.js` (progress, panel, summary, retry), `review-core.js` (labels and accuracy), `review-explain.js` (why a move was bad), `sf-engine.js` (Stockfish).

- **One Review button:** it starts at once at Standard depth with Stockfish (the built-in engine when Stockfish cannot run). Cancel, Escape and the phone's Back button stop it. Depth and engine are under Advanced in Settings (`chessReviewDepth`, `chessEngine`).
- **Summary:** result, accuracy and up to three moves that decided the game, each with an explanation, **Show why** and **Try again**. Everything else is behind **All details**. One game cannot support a rating, so the summary shows none.
- **Explanations** cover inaccuracies, mistakes, blunders and misses, for both sides. They only say what the board and the engine lines prove (a piece left unprotected, a lost exchange, a fork, a pin, a skewer, an uncovered attack, a mate, a missed capture or mate). When no reason can be proved they give the opponent's best reply with its line. English and Urdu texts are in `review-explain.js`; the panel uses the coach's caption language. The coach's recorded lines are not changed.
- **Causes:** each of your own mistakes, blunders and misses is saved with a short code for its proven reason (`CAUSES` in `review-explain.js`, for example `ignored-threat`), or `null` when no reason was proved.
- **Weekly report** (top of Insights, `weekly-core.js` and `weekly.js`): the most common cause of the week (Monday to Sunday, local time), an example, those positions to practise, and whether it is getting rarer per 100 of your own moves compared with the four weeks before. It needs 3 reviewed games and 80 of your moves on both sides, and a difference that is unlikely to be chance. Small totals per game are kept in `chessWeekly`, also after an analysis made room for a newer one, and are part of the backup. `WeeklyCore.sentence()` gives the week in one sentence, or `null`.
- **Show why** plays the line on the board and goes back to the game. Tall phones show the explanation under the board, shorter ones behind a **Why** button.
- **Great** is for the only good move when it had to be found. It is not given for taking back, taking something that is simply free, moving an attacked piece to safety, answering a check, the only legal move, mate in one or a safe promotion (`obviousMove`).
- **Deeper check:** a Standard review looks again at inaccuracies and worse, great and brilliant moves, and moves close to a label boundary, both sides of each move, up to depth 18. `deepPlan` picks the order and the whole pass stops after about 40 seconds (`RV_DEEP_MS`), so long games get fewer positions rejudged.

## How the bots play
The bots use the engine in `bot.js` (Stockfish is only for reviews). `bots.js` and `personas.js` hold the rosters; `personas.js` also builds "Your match".
- **Mistakes** (`profile.eyes`): a bot searches normally, but moves that are hard to see can be missing from its search, mostly your replies. `hardness` scores a move: long lines, diagonals, knight moves, backward moves, moves that take nothing, lines that just opened and pieces that just lost their guard are harder; a big prize or an attack by a pawn is easier; a full board makes everything harder. `see` is the hardness a bot sees half of the time. What it sees is drawn once per turn, so an overlooked threat is overlooked in every line it considers.
- **Limits:** a close recapture on the square a piece moves to and a close attack on a queen are always seen, a move the bot itself sees to lose about two pawns or more is never played, and weak bots do not put a piece where a neighbour takes it for nothing.
- **Style:** `style` changes what a bot likes, `plan` is the set-up it aims for in the first moves, `book` holds its opening lines (UCI, checked by `test_bot_human.js`), and the extra values in `eyes` (`knight`, `diag`, `far`, `still`, `end`) are its weak spots. `opens`, `plus` and `minus` say the same on the Play page: change them together.
- **"Your match"** has the id `match-<strength>`, so saved, resumed and old games show the strength they were played at. `matchLevel` in `rating.js` computes the next strength from the counted games only (start 500, bigger steps until the first turn, then about 20 per game). Its games are rated against that strength. Your rating does not feed back into it.
- **Other game modes** have their own search (`variant-bot.js`), which does not use `eyes`: the numbers for it are in `profile.modes`.
- The ratings order the bots. They are not human ratings. After a change to a profile, play the bot against its old version and its neighbours before you ship it.

## Scan a board
On the Analysis board, "Scan a board" (also in Options, under Load FEN / PGN) reads the position from a photo in the browser: take or choose a photo, turn and frame it, check the position, choose whose turn it is, Analyse. Squares the app is not sure about carry a "?" until you pick the piece.
- **Files:** `scan-ui.js` (screens), `scan-core.js` (picture maths, limits, the model's address and sha256; no DOM, tested by `test_scan.js`), `scan-worker.js` (runs the model), `scan.css`, `scan/ort-1.31.1/` (ONNX Runtime Web, self-hosted). Nothing of it is loaded before the button is used.
- **The model is not in the repo.** Run `bash game/scripts/fetch-scan-model.sh` to put it into `game/scan/model/` (git-ignored, sha256 checked). Without it the scan screen says that scanning is not available yet and offers no download (it asks the server for the file first). A deployed site needs the same step before `build.js` in the workflow, or `MODEL.url` in `scan-core.js` set to the publisher's pinned address (it is in the comment there). Read `NOTICE.md` first: noncommercial use only.
- **Download:** asked for once, 51 MB (model 35.9 MB, runtime 14.8 MB), kept in the cache `chess-scan-v1`, which app updates leave alone; after that it works offline. "Clear offline data" removes it.
- **Privacy:** the photo is read in memory, never sent or saved, and let go when the scan closes.
- **How well it reads** (measured with known positions from two filmed games, low camera angle, 43 pictures of 320 or 644 px that were not used for choosing the limits): 95 of 100 squares right on the whole photo and 96 with the frame set by hand, and only 4 or 5 of the 43 boards fully right. The "?" marks caught 69 of 100 wrong squares (82 with the frame), so every board has to be compared with the photo. Usual mistakes: a wrong kind of piece, extra pieces behind tall ones. Sharp photos from higher up were not measured.
- **Time:** about 20 to 25 s per photo on a busy laptop (i7-10510U, one thread, because GitHub Pages cannot send the headers threads need), and about 95 s with Chrome's 4x CPU slowdown.

## Learn course
36 lessons in 7 units (pieces, rules, checkmate patterns, tactics, openings, endgames, strategy). The original 17 live in `game/coach/lessons.json` (voiced, audio-validated). Everything newer is written in a compact format in `game/coach/lessons-src.js` and built with:
```sh
node game/scripts/build-lessons.js          # -> game/coach/lessons-extra.json (Urdu TTS text, FENs, hints derived; checked against the engine)
node game/coach/validate_lessons.js --extra  # re-checks the built file
node game/scripts/build-embed.js             # refresh the file:// fallback data
```
All lessons are spoken. After changing a text, record it again, see "Regenerate coach audio".
Progress (`chessCoachProgress`, schema v2): done lessons, resume step, stars (3 = no mistakes or hints), XP, daily streak, placement level and spaced-repetition data for the Practice button. Old v1 saves load unchanged. It is included in Settings backups.
Deep links: `learn.html?lesson=fork`, `puzzles.html?tag=fork` (`?tag=all` clears the theme), `puzzles.html?mode=daily`, `puzzles.html?mode=rush`, `puzzles.html?set=mistakes` (missed tactics), `mistakes.html?start=due`, `endgames.html#kqk`.

## Build, check, test
```sh
node game/scripts/build.js --check          # validate + size report, writes nothing
node game/scripts/build.js --out dist       # clean deployable tree in ./dist (relative to the cwd; this is what CI deploys)
node game/scripts/test-pwa.js               # Playwright end-to-end PWA test (needs global playwright + Chrome)
node game/scripts/test-structure.js         # Playwright: the next step for three kinds of players, where old and new links lead, Home and Practice at phone sizes
node game/scripts/test-bot-play.js          # Playwright: any legal move against a bot is played at once, the coach speaks only after mistakes and never gives a hint unasked, greetings are text only
node game/scripts/test-scan.js              # Playwright touch test of "Scan a board" with a stand-in for the model (no photo or model needed)
node game/scripts/make-icons.js             # regenerate PNG/ICO app icons from game/icons/icon.svg (uses Playwright Chromium)
node game/scripts/lint-rules.js             # house design rules (also run by build.js --check), see "Design rules"
node game/scripts/hues.js [--fix]           # every shade on its colour family's hue (--fix snaps them)
node game/scripts/meta.js [--check]         # write / check the description + share tags of every page
node game/scripts/make-og.js                # redraw the link-preview image icons/og-image.png (uses Playwright Chrome)
```
`build.js` checks: no root-absolute URLs (`src="/..."`, `url(/...)`, `fetch('/...')`, ...), every local reference exists, manifest icons exist with the right pixel size, every page has the PWA head tags, the house design rules hold (`lint-rules.js`), and prints a size report (warns above 1 GB or for files above 50 MB; errors above 100 MB). The build is only needed for deploying (the source tree runs as-is for development): it copies a clean tree to `dist/` (git-ignored), leaving out `scripts/`, `tools/` and tests, so that the deployed `sw.js` has no `__BUILD__` placeholder. It stamps the service-worker `CACHE_VERSION` with a content hash and writes `precache-manifest.json`.

Not deployed (excluded): `scripts/`, `tools/`, `tests/`, `test_*.js`, `validate_*.js`, `build-worker.js`, `lessons-src.js`, all `*.md`, `SPEC.md`, `lessonhunt*`, `.gitignore`.
> The build scripts live in `scripts/` rather than `tools/` because the repo-root `.gitignore` ignores any directory named `tools/`.

If you edit `engine.js`/`bot.js`, re-run `node build-worker.js` (from `game/`) to refresh `worker-src.js`.

## Deploy to GitHub Pages
1. Push this repo to GitHub (branch `master`).
2. Repo **Settings -> Pages -> Build and deployment -> Source: GitHub Actions**.
3. Push a change under `chess/game/`, or run the workflow manually (**Actions -> Deploy chess to GitHub Pages -> Run workflow**). The workflow `.github/workflows/pages.yml` runs the `game/test_*.js` unit tests, then `node game/scripts/build.js --out dist` from the repo root, and deploys `dist/` (never the raw `game/` folder).
4. The site appears at `https://<user>.github.io/<repo>/` (project site, so everything is under `/<repo>/`; that is why all URLs are relative).

Verified under a simulated project subpath (`/REPO/`) and at a site root: all pages load without 404s, bots/review (Web Worker) work, the service worker scopes to the app folder, and everything except uncached voice clips works offline. GitHub Pages specifics: pages are served with `Cache-Control: max-age=600`, so a new deploy can take up to ~10 minutes to be picked up (the service worker script itself is always revalidated, then the "Update available" toast appears); `404.html` computes the right home link for project vs user sites; `localStorage` is per origin, so every project site under `USER.github.io` shares it (this app only uses keys starting with `chess`, and cache names starting with `chess-`). The first visit never downloads the ~166 MB of voice clips; they stream on demand (Pages supports HTTP Range).

Size notes: the coach audio is about 166 MB (6,052 mp3 clips). GitHub limits files to 100 MB (all are far below) and recommends published sites stay under about 1 GB, with a 100 GB/month soft bandwidth limit. Clips are fetched on demand, not at install, so visitors do not download the whole set unless they use "download voice".

## Install as an app
- **Android (Chrome):** open the site, use the in-app "Install" button or the browser menu -> *Install app* / *Add to Home screen*.
- **iOS (Safari):** tap Share -> **Add to Home Screen**. iOS has no install prompt, so the app shows a hint. Use Safari; other iOS browsers cannot install web apps (except in recent iOS versions where they may offer it too).
- **Desktop Chrome/Edge:** install icon in the address bar.

## Offline behaviour
- First visit precaches the app shell (pages, scripts, styles, piece images, icons, coach JSON; about 2 MB). After that every page works offline. Pages are fetched network-first (so updates arrive) with the cached copy as fallback; `offline.html` is shown for pages never cached.
- Coach voice clips are cached as they are played (cache-first, Range requests supported). In Settings you can pre-download a whole voice (one coach + one language, an English voice is 855 clips, 15 to 18 MB) for fully offline coaching: `PWA.downloadVoice(coachId, lang, onProgress)`.
- When a new version is deployed you will see "Update available - Reload".
- "Scan a board" keeps its own cache (`chess-scan-v1`), filled only after you agree to the download.
- JS API: `window.PWA` (`canInstall`, `install`, `isInstalled`, `isIOS`, `downloadVoice`, `cachedVoices`, `cacheSize`, `clearCaches`, `persist`, `update`, `swVersion`, `onChange`) and a `pwa-change` window event; see the header of `game/pwa.js`.
- Fonts from Google Fonts are cached after first use; without them Urdu text falls back to system fonts.

## Where your data is stored
Everything stays on your device; there is no server and no account. localStorage keys: `chessGameV1` (current game), `chessSettings`, `chessBot`, `chessColor`, `chessTc`, `chessMuted`, `chessCoach` and `chessCoachProgress` (coach settings and lesson progress); game history/larger data may use IndexedDB. Settings has backup (export) and restore (import). Clearing site data, uninstalling the app or using private browsing erases it, so export a backup first. iOS may purge storage of sites unused for weeks; installing to the Home Screen and `PWA.persist()` reduce that risk.

## Regenerate coach audio
The English clips are recorded with the Kokoro voice model on your own computer; nothing is uploaded. `tts/kokoro_coach.py` compares the texts in `game/coach/lessons.json`, `lessons-extra.json` and `lines.json` with `game/coach/audio/clips.json` and records only what is new or changed:
```sh
PY=path/to/.venv/bin/python                         # a Python with kokoro-onnx and soundfile
$PY -I tts/kokoro_coach.py plan                     # what is missing
$PY -I tts/kokoro_coach.py synth --minutes 1        # record for a minute; run again until it says "0 left"
$PY -I tts/kokoro_coach.py check --minutes 1        # optional: transcribe with whisper.cpp
$PY -I tts/kokoro_coach.py report                   # clips that were heard differently
$PY -I tts/kokoro_coach.py publish                  # encode, delete clips no line uses, write manifest.json and clips.json
node game/scripts/build-embed.js && node game/test_coach_audio.js
```
- The model files `kokoro-v1.0.onnx` and `voices-v1.0.bin` come from the kokoro-onnx releases. Set `KOKORO_MODELS` to their folder and `WHISPER_CPP` to a built whisper.cpp with `ggml-base.en.bin`.
- Each coach's voice is one setting, `voices.en` in `game/coach/coaches.json`. Changing it records all clips of that coach again. `sample --voice` tries a voice first.
- Squares, single letters and words such as "en passant" and "castling" get a fixed pronunciation in the script. After changing one, add `--redo <pattern>` to `synth` and `publish`.
- A line whose caption is filled in at run time (`{san}`) has no clip and is shown as text.
- When a new version is installed, the service worker compares `clips.json` with the one it had and drops cached clips that were recorded again or removed.
- The Urdu clips were made with `tts/gen_coach_audio.py` and are switched off. Read `NOTICE.md` about both voice sources.

## Troubleshooting
- **Stale content / old version:** hard refresh (Ctrl+Shift+R), or DevTools -> Application -> Service Workers -> *Unregister*, then Storage -> *Clear site data*. In the app, "Clear offline data" calls `PWA.clearCaches()`.
- **Install button missing:** needs HTTPS (or localhost), a valid manifest, and not already installed. Chrome only fires the prompt after some engagement. iOS never shows one.
- **Works on localhost but not on GitHub Pages:** look for a root-absolute URL (`/foo`); run `node game/scripts/build.js --check`.
- **Voice silent offline:** that voice's clips were never downloaded or played online; download it in Settings.
- **Action shows 404 on deploy:** confirm Pages source is "GitHub Actions" and that `chess/game/scripts/` is committed (not hidden by `.gitignore`).
# Chess-Mate
