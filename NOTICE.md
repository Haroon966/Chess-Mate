# Notice, credits and licence caveats

This file is an honest summary, not legal advice. Check the items marked **CONFIRM** before distributing the game publicly or commercially.

## ACTION REQUIRED before public or commercial release
Three items are still open and must be resolved by the project owner. Nothing below has been confirmed yet.

- [ ] **Urdu coach clips (edge-tts / Microsoft Edge neural voices):** the app is in English and never plays or downloads them, but the files in `game/coach/audio/*/ur/` are still in the repository and on the published site. Confirm that Microsoft's terms allow publishing generated clips, or remove or replace them. The `edge-tts` library is unofficial. The English clips are no longer from this source.
- [ ] **AI-generated piece art (`game/pieces/*.png`) and icons (`game/icons/*`):** confirm that the image generator's terms grant the rights you need (including commercial use and redistribution), and that you are comfortable with the copyright status of AI-generated imagery in your jurisdiction.
- [ ] **Board reader (ChessQ, noncommercial licence):** confirm that the site is noncommercial, and read the section "Board reader" below before the model file is served from this site.

## Code
- The chess rules engine, bots, coach, UI and PWA code in `game/` are original to this project. The bots use only this in-repo engine. The one third-party chess engine is **Stockfish.js (WASM)**, used only by Analyze and the post-game review: see the Stockfish section below. "Scan a board" also uses a third-party model and runtime: see the board reader sections.
- The **Lichess puzzle database is NOT included.** Any puzzles are hand-written.
- No analytics, ads or tracking. No backend; user data stays in the browser.

## Stockfish (Analyze and game review only) - GPLv3
- `game/sf/stockfish-19-lite-single.js` and `game/sf/stockfish-19-lite-single.wasm` are the unmodified **Stockfish.js 19.0.1** "lite, single-threaded" build by Nathan Rugg (c) 2026 Chess.com, LLC, based on **Stockfish** (c) T. Romstad, M. Costalba, J. Kiiski, G. Linscott and other Stockfish contributors, with neural nets by Chris Bao (sscg13). Both are licensed under the **GNU General Public License v3** (full text: `game/sf/COPYING.txt`).
- Source code: Stockfish.js https://github.com/nmrugg/stockfish.js (npm package `stockfish@19.0.1`, https://www.npmjs.com/package/stockfish) and Stockfish https://github.com/official-stockfish/Stockfish . The files above are shipped exactly as published, so the corresponding source is the one at those links (nets: https://tests.stockfishchess.org/nns?network_name=nn-61e7af4bb97d).
- How it is used: `game/sf-engine.js` starts the engine as a separate Web Worker and talks to it only through UCI text messages; it is loaded on demand when Analyze or a game review is opened (no SharedArrayBuffer, so it works on plain static hosting). The rest of the game code does not link against it. If the engine cannot load (for example on `file://`), the built-in engine is used instead.
- **CONFIRM (project owner):** this repository has no `LICENSE` file. Shipping the GPLv3 engine as a separate program alongside the project's own code is the usual "aggregate" arrangement, and the GPL obligations for the engine files (licence text, source link, no extra restrictions) are met by this section and `game/sf/COPYING.txt`. If you later choose a licence for the rest of the project, check that it does not restrict recipients' GPLv3 rights in the Stockfish files; if you modify the engine files you must publish the modified source under GPLv3.

## Board reader (Scan a board only): ChessQ, PolyForm Noncommercial 1.0.0
- "Scan a board" on the analysis board reads a photo with **ChessQ V6 Lite**, INT8 (`cq-vit-s-644-v6-seed1-onnx-int8-r1.onnx`, 35.9 MB), by Joël Seytre: https://huggingface.co/joelseytre/chessq-lite , code https://github.com/JSeytre/chessqueries . The file is used unchanged. **It is not in this repository**: `game/scripts/fetch-scan-model.sh` puts it into the git-ignored folder `game/scan/model/` and checks its sha256.
- The model weights are under the **PolyForm Noncommercial License 1.0.0** (https://polyformproject.org/licenses/noncommercial/1.0.0). The line its author requires is: `Required Notice: Copyright (c) 2026 Joël Seytre.`
- The weights build on **DINOv2** (c) Meta Platforms, Inc. and affiliates, Apache License 2.0.
- What the licence asks for when the file is passed on (a site that serves the file passes it on to its visitors): everyone who gets a copy also gets the licence terms or their URL, and the Required Notice line. Both, the publisher's NOTICE and the Apache 2.0 text are in `game/scan/LICENSES.txt`, which is deployed with the site and linked from the scan screen.
- What it limits: use is allowed for **noncommercial purposes only**, and the licence cannot be sublicensed or transferred. Ads, a paid version or any other commercial use of the app with this model needs a separate licence from the author.
- **CONFIRM (project owner):** that the site is and stays noncommercial, and where the model file is served from (this site, or its publisher at a pinned revision: the `url` in `MODEL`, `game/scan-core.js`).

### The board reader and Stockfish on one site
The facts, without a legal conclusion:
- Stockfish is under the GPLv3. Section 10 says "You may not impose any further restrictions on the exercise of the rights granted or affirmed under this License", and the GPL allows commercial use. Section 5 says that including a covered work in an "aggregate" (separate and independent works that are not combined "such as to form a larger program") "does not cause this License to apply to the other parts of the aggregate" (https://www.gnu.org/licenses/gpl-3.0.html).
- The model is under a licence that forbids commercial use. The Free Software Foundation does not count licences with such a limit as free software licences (https://www.gnu.org/philosophy/free-sw.html).
- How they are used here: two files that do not contain each other, in two separate Web Workers, never loaded together by one worker. The scan gives the app a position (a FEN), and the app sends that position to Stockfish as UCI text. The scan's code does not call Stockfish, and Stockfish works without the scan.
- The FSF's FAQ says that whether two parts are an aggregate or one program depends on how they communicate and what they exchange, and that it is a legal question judges decide in the end (https://www.gnu.org/licenses/gpl-faq.html#MereAggregation).
- **CONFIRM (project owner):** that you are comfortable with offering both on one site; ask a lawyer if it matters.

## ONNX Runtime Web (Scan a board only) - MIT
- `game/scan/ort-1.31.1/ort.wasm.bundle.min.mjs` and `ort-wasm-simd-threaded.wasm` are the unmodified files of the npm package `onnxruntime-web@1.31.1` (c) Microsoft Corporation, **MIT License** (https://github.com/microsoft/onnxruntime). The licence text is in `game/scan/LICENSES.txt`, the notices of the parts inside it in `game/scan/ort-1.31.1/ThirdPartyNotices.txt`; both must stay with the files. Served from this site, never from a CDN.

## Piece artwork (`game/pieces/*.png`, `game/icons/*`)
- The piece images were **AI-generated** (the project owner's own generations). **CONFIRM** that the generator's terms give you the rights you need (including commercial use and redistribution) and that you are comfortable with the copyright status of AI-generated imagery in your jurisdiction.
- The app icon (knight mark, `game/icons/icon.svg`) is original artwork made for this project; PNG/ICO sizes are generated by `game/scripts/make-icons.js`.

## Coach voices (`game/coach/audio/**`)
### English: Kokoro
- The English clips were made on the project owner's computer with **Kokoro-82M v1.0** by hexgrad, an open text-to-speech model, through the `kokoro-onnx` library (`tts/kokoro_coach.py`). Voices: `bm_george` (Coach Shoaib), `am_puck` (Coach Sameer), `am_michael` (Coach Ali), `am_fenrir` (Coach Zeeshan). They are the model's own voices, not copies of a real person made for this project.
- **What the licence says.** The model page, https://huggingface.co/hexgrad/Kokoro-82M (read on 24 December 2026, revision `f3ff3571791e39611d31c381e3a41a3af07b4987`), gives the licence as `apache-2.0` and says: "This is an Apache-licensed model, and Kokoro has been deployed in numerous projects and commercial APIs. We welcome the deployment of the model in real use cases." The voice files are part of that repository and its `VOICES.md` states no separate licence for the English voices. The page does not mention the generated audio on its own; the Apache License 2.0 puts no condition on what the model is used to make.
- **What the page says about the training data.** "Kokoro was trained exclusively on permissive/non-copyrighted audio data and IPA phoneme labels." It lists public domain audio, audio under licences such as Apache and MIT, and synthetic audio made by closed text-to-speech models of large providers. Two CC BY sources are named: Koniwa `tnc` (CC BY 3.0) and SIWIS (CC BY 4.0), which concern Japanese and French. These are the author's statements; nobody has checked them for this project.
- `kokoro-onnx`, by thewh1teagle, is under the MIT licence and gives "kokoro model: Apache 2.0" (https://github.com/thewh1teagle/kokoro-onnx). It uses eSpeak NG (GPLv3) to look up pronunciations. The model, the libraries and eSpeak NG only run on the computer that makes the clips. **None of them is in this repository or on the site**, only the finished recordings.

### Urdu: Microsoft Edge voices, not cleared
- The Urdu clips (`game/coach/audio/*/ur/`) were made with **Microsoft Edge neural text-to-speech voices** through the **unofficial `edge-tts` Python library** (`tts/gen_coach_audio.py`). This is not an official, licensed Microsoft API.
- They are switched off: the app plays, downloads and caches English clips only. They stay in the repository in case Urdu comes back.
- **CONFIRM before relying on them:** whether these clips may be published is the same open question that the English ones had. If in doubt, take them out or make them again with a voice whose licence clearly allows it. Kokoro has no Urdu voice.
- Older English clips made with the same Microsoft voices are still in the git history.

## Fonts
- Noto Nastaliq Urdu and Noto Naskh Arabic are **self-hosted** in `game/fonts/` (woff2 subsets: arabic and latin, loaded via `game/fonts/fonts.css`). They are licensed under the SIL Open Font License 1.1; the licence text and copyright notices are in `game/fonts/OFL.txt`. No request is made to Google for fonts, so visitor IPs are not sent to Google and the fonts work offline (they are precached by the service worker).

## Puzzles (`game/puzzles-data.json`)
- About 2000 puzzles sampled from the **Lichess puzzle database** (https://database.lichess.org/#puzzles), released under **CC0** (public domain). Converted and verified by `game/scripts/build-puzzles.js`. Not affiliated with or endorsed by Lichess.

## Trademarks
- "Chess Coach" is a descriptive working name. The game is not affiliated with or endorsed by Chess.com, Lichess, Microsoft or Google; any visual resemblance of the UI palette to other chess sites is incidental, so review it before publishing widely.
