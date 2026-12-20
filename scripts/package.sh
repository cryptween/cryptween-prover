#!/bin/bash
# Builds a self-contained prover folder for one platform: a Node runtime, the
# prover, its production dependencies and the ZK files. The daemon ships this
# folder next to its own binary and runs bin/cryptween-prover(.cmd).
#
# Usage: scripts/package.sh <linux-x64|darwin-x64|darwin-arm64|win-x64> [node version]
# Native modules (koffi) ship prebuilt binaries for every platform, so the
# folder can be built on any OS.
set -euo pipefail

PLATFORM="${1:?platform: linux-x64, darwin-x64, darwin-arm64 or win-x64}"
NODE_VERSION="${2:-22.13.1}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION=$(node -p "require('$ROOT/package.json').version")
OUT="$ROOT/dist/cryptween-prover-$VERSION-$PLATFORM"

rm -rf "$OUT" && mkdir -p "$OUT/bin" "$OUT/app"
cp -r "$ROOT/src" "$ROOT/package.json" "$ROOT/package-lock.json" "$ROOT/LICENSE" "$OUT/app/"
(cd "$OUT/app" && npm ci --omit=dev)   # postinstall downloads the ZK files

case "$PLATFORM" in
  win-x64)
    curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-win-x64.zip" -o "$OUT/node.zip"
    unzip -q -j "$OUT/node.zip" "node-v$NODE_VERSION-win-x64/node.exe" -d "$OUT/bin" && rm "$OUT/node.zip"
    printf '@echo off\r\n"%%~dp0node.exe" "%%~dp0..\\app\\src\\cli.js" %%*\r\n' > "$OUT/bin/cryptween-prover.cmd"
    ;;
  linux-x64|darwin-x64|darwin-arm64)
    curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-$PLATFORM.tar.gz" \
      | tar -xz -C "$OUT/bin" --strip-components=2 "node-v$NODE_VERSION-$PLATFORM/bin/node"
    printf '#!/bin/sh\nDIR="$(cd "$(dirname "$0")" && pwd)"\nexec "$DIR/node" "$DIR/../app/src/cli.js" "$@"\n' > "$OUT/bin/cryptween-prover"
    chmod +x "$OUT/bin/cryptween-prover"
    ;;
  *) echo "unknown platform $PLATFORM" >&2; exit 1 ;;
esac

(cd "$ROOT/dist" && tar -czf "$(basename "$OUT").tar.gz" "$(basename "$OUT")")
echo "built $OUT.tar.gz"
