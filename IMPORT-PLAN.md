# Plan: free review of chess.com games (username lookup + PGN paste)

Goal: a player enters their chess.com username, sees their games, taps one, and gets the app's own full
engine review (Stockfish, move labels, accuracy, retry). Pasting a PGN from any site works too. No server, no
cost: everything runs in the player's browser on GitHub Pages.

## Verified facts (2026-12-08)
- `https://api.chess.com/pub/player/<user>/games/archives` and `.../games/<YYYY>/<MM>` return JSON with
  `access-control-allow-origin: *`, so a page on GitHub Pages can call them directly. No key, no login.
- Unknown user: HTTP 404 `{"code":0,"message":"User \"x\" not found."}`.
- Serial requests are unlimited; parallel requests can get 429. Data can lag 12–24 h behind live play.
- An active player's month can be 1000+ games / 4+ MB of JSON.
- The existing `PGN.parse` read all 1045 real games of a sample month with zero errors (`[%clk]` comments included).
- chess.com terms: commercial use allowed; must say "not affiliated with Chess.com"; must not copy their IP
  (the name "Game Review", their classification glyphs/colours, board/piece designs, sounds).

## Architecture
| Piece | File(s) | Owner |
|---|---|---|
| API client + game normalisation + PGN helpers (pure, no DOM, UMD) | `game/chesscom.js`, `game/test_chesscom.js`, `game/tests/chesscom-fixture.json` | Agent A |
| Import page (username list + paste tab) | `game/import.html`, `game/import-page.js`, `game/import.css` | Agent B |
| Wiring into the existing app | `store.js`, `app.js`, `review-ui.js`, `review-history.js`, `pages.js`, `shell.js`, `scripts/test-mobile.js`, `README.md`, new `game/test_store_import.js` | Agent C |

Flow: `import.html` → `ChessCom` client fetches archives → month list → tap game → `ChessCom.toHistoryRecord()`
→ `Store.history.add(record)` → `game.html?review=<id>&auto=1` → board loads in "import" mode with your colour
→ the Analyse dialog opens automatically → normal review.

### Shared contracts
History record for an imported game (`Store.history.add` must keep the extra fields):
```
{ id:'cc_<uuid>' | 'pg_<hash>', date:ms, pgn, result:'1-0'|'0-1'|'1/2-1/2'|'*', bot:null, color:'w'|'b'|null,
  moves:<plies>, mode:'import', tc:null, reason:'Won by resignation',
  src:'chess.com'|'lichess'|'pgn', url|null, white, black, wElo|null, bElo|null, opp|null, oppElo|null,
  tcText:'3+0'|'10+5'|'1 day'|null, timeClass:'bullet'|'blitz'|'rapid'|'daily'|null }
```
URL: `game.html?review=<id>&auto=1` (`auto` is removed from the URL once used, so a reload does not re-open the dialog).

## Edge cases and solutions
| # | Case | Solution |
|---|---|---|
| 1 | Username typed with spaces, capitals, `@`, or a pasted profile URL (`chess.com/member/X`) | `normalizeUsername` trims, strips `@`/URL, lower-cases; validates `[a-z0-9_-]{3,25}` |
| 2 | Username does not exist / closed account | 404/410 → "No chess.com player called X" |
| 3 | Player has no games | Empty state with a link to the paste tab |
| 4 | Device offline | Detect `navigator.onLine`/network error → "You're offline" + paste tab still works |
| 5 | Cloudflare blocks the browser (403) or CORS/network failure while online | kind `blocked` → explain and offer paste PGN |
| 6 | Rate limit (429) | One request at a time (serial queue); retry 1s/2s/4s, honour `Retry-After`; then a friendly error |
| 7 | Slow network | 15 s timeout via AbortController → kind `timeout` + Retry button |
| 8 | 5xx / bad JSON | kinds `server` / `bad_data` + Retry |
| 9 | Game played minutes ago is missing | Note under the list: "new games can take a few hours to appear — paste the PGN instead" |
| 10 | Huge months (1000+ games, 4 MB) | Fetch one month at a time; render 30 at a time with "Show more"; never store whole months in localStorage |
| 11 | Variants (chess960, bughouse, crazyhouse, 3-check, KOTH) | `supported:false` + reason; card shown greyed out, not clickable |
| 12 | Aborted / 0-move games | `supported:false`, "No moves were played" |
| 13 | Games from a set-up position (`[FEN]`/`[SetUp]`) | Parser already supports FEN start; tested |
| 14 | PGN quirks: `{[%clk]}`, NAGs, `1...`, `\r\n`, `0-0`, `e8=Q`, `+`/`#`, `!?` | `cleanPgn` strips `{[%…]}`; parser tested on real data |
| 15 | Pasted text has several games | `splitPgn` → pick-a-game list |
| 16 | Pasted text is a game URL (chess.com/lichess) | Explain: there is no public "game by id" endpoint; use the username tab or copy the PGN |
| 17 | Which side am I? | Username match (case-insensitive) in both tabs; paste tab also has White/Black/Both chips; unknown → review both sides |
| 18 | Same game imported twice | Stable id (`cc_<uuid>`, `pg_<hash>`) → upsert, no duplicates |
| 19 | Imports pushing the player's own games out of the 100-game history | When over the cap, evict the oldest *imported* games first |
| 20 | Storage full / private mode | Store's existing in-memory fallback; review still opens for this session |
| 21 | Dates / time zones | `end_time` (UTC seconds) → local date |
| 22 | Result and reason text | Map chess.com codes (win, checkmated, resigned, timeout, agreed, repetition, stalemate, insufficient, 50move, timevsinsufficient, abandoned, lose) to plain English |
| 23 | Game ended on time / resignation (board not mate) | Result taken from the `Result` tag (existing `loadGame` path) |
| 24 | Usernames/tags in HTML (XSS) | Escape every dynamic string; links built only from `https://www.chess.com/` URLs |
| 25 | Privacy | Username saved only on the device; requests go browser → chess.com directly; About page says so |
| 26 | Service worker | Cross-origin requests already bypass the SW; nothing to cache there |
| 27 | User changes username mid-load / double taps | Request token: stale responses are dropped; buttons disabled while loading |
| 28 | Long games | Existing progress bar; nothing new |
| 29 | Mobile keyboard | `autocapitalize=off`, `autocorrect=off`, `spellcheck=false`, `enterkeyhint=search` |
| 30 | Back button from the review | Page state in the URL (`?u=&m=`) + a sessionStorage cache of the last list (only if small) |
| 31 | Review summary names ("You vs Bot") | New `cfg.mode:'import'` with `cfg.opp` name/rating; "You" = your colour |
| 32 | IP / branding | Feature called "Import & analyse"; our own labels/colours; "not affiliated with Chess.com" on page + About |
| 33 | Looking up someone else (e.g. a GM) | "You" = the searched player; labelled with their name |
| 34 | No custom request headers | Avoids a CORS preflight (browsers cannot set User-Agent anyway) |
| 35 | Tests must not hit the network | Unit tests use `tests/chesscom-fixture.json` + a fake `fetch` |

## Not in this round (possible later)
- Lichess username lookup (its API is also free) and fetching a single game by URL.
- Saving finished reviews of imported games so re-opening does not re-analyse.

## Verification
`for f in game/test_*.js game/coach/test_*.js; do node $f; done`, `node game/scripts/build.js --check`, and a headless browser run of
`import.html` against the fixture (fetch stubbed) plus one real request.
