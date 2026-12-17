#!/usr/bin/env bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$ROOT/bin"
cd "$ROOT/go/bots-core"
CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o "$ROOT/bin/bots-core" .
printf '%s\n' "built: $ROOT/bin/bots-core"
wc -c < "$ROOT/bin/bots-core"
file "$ROOT/bin/bots-core" || true
