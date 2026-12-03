#!/bin/sh
set -eu
if [ "$#" -ne 2 ]; then echo 'Usage: build-oracle.sh vendor/gearmulator output-dir' >&2; exit 1; fi
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
chip="$1/source/ronaldo/esp"
mkdir -p "$2"
em++ -std=c++17 -O2 -I "$chip" "$here/oracle.cpp" "$chip/esp-wasm-bridge.cpp" -sALLOW_TABLE_GROWTH=1 -sALLOW_MEMORY_GROWTH=1 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=node --no-entry -o "$2/oracle.mjs"
