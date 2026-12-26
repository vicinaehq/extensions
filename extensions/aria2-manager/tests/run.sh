#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
./node_modules/.bin/tsc --strict --target es2020 --module commonjs --esModuleInterop --skipLibCheck --outDir "$build" src/lib/ytdlp.ts src/lib/aria2.ts src/lib/mutation.ts src/lib/model.ts src/lib/system.ts src/lib/safe-files.ts
ARIA_TEST_BUILD="$build" node "${1:-tests/regressions.cjs}"
