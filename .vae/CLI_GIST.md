# Project commands

- VERIFIED[demo] `make start` runs `node scripts/serve.mjs` detached at http://127.0.0.1:4173/demo/ (COOP/COEP); `make status|log|stop`; logs append to var/log/, SIGTERM exits 0.
- VERIFIED[build] `source tmp/emsdk/emsdk_env.sh && python3 scripts/build-engines.py --model virus-b --jobs 16 && bun run build` rebuilds from vendor/gearmulator; `scripts/vendor-diff.py` diffs it against the pristine archive.
- VERIFIED[firmware] `make firmware` unpacks firmware/*.zip|bin into input/{jp8000,virus-b}.bin by SHA-256; tests/firmware.test.ts, e2e pitch/rack and `make bench` read them.
- VERIFIED[receipts] after host or engine changes: `node scripts/qualify.mjs MODEL input/MODEL.bin PRIOR.json MODE evidence/…json` and `node tests/oracle/compare_controls.mjs …`, then `node scripts/check-release.mjs`.
- VERIFIED[qa] `make verify` runs source checks and opens a packed library and real Chromium worklet.
