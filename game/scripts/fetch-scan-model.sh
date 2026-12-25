#!/usr/bin/env bash
# Downloads the model of "Scan a board" (ChessQ V6 Lite INT8, about 36 MB) into game/scan/model/, which git ignores.
#   bash game/scripts/fetch-scan-model.sh
# ChessQ is by Joel Seytre, under the PolyForm Noncommercial License 1.0.0: read NOTICE.md before you publish the file.
set -euo pipefail
cd "$(dirname "$0")/.."
name=cq-vit-s-644-v6-seed1-onnx-int8-r1.onnx
sha=b5469a816bbc0c0574c4c02da6aff95286b1e3c90cb233e4e3d8750e1eed6e51
url="https://huggingface.co/joelseytre/chessq-lite/resolve/a0393fdd5a7dfafd1a6d91e0d9b7c50aeacff025/$name"
out="scan/model/$name"
check() { echo "$sha  $1" | sha256sum -c --status; }
mkdir -p scan/model
if [ -f "$out" ] && check "$out"; then echo "already there: game/$out"; exit 0; fi
curl -fL --retry 2 -o "$out.part" "$url"
if ! check "$out.part"; then rm -f "$out.part"; echo "The file does not have the expected sha256. Nothing was kept." >&2; exit 1; fi
mv "$out.part" "$out"
echo "saved: game/$out"
