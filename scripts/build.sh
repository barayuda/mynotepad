#!/usr/bin/env bash
# Builds the static site into dist/: Blood checks + tests, app.wasm, then the web/ shell.
set -euo pipefail
cd "$(dirname "$0")/.."
blood="${BLOOD:-blood}"
"$blood" check
"$blood" lint
"$blood" test
rm -rf dist
mkdir -p dist
"$blood" build mynotepad.bw_call -o dist/app.wasm --emit cdylib --target wasm32-unknown-unknown --opt z --lto full
cp -R web/. dist/
ls -l dist dist/bw
