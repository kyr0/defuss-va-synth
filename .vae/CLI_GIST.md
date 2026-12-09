# Project commands

- VERIFIED[demo] `make start` runs `node scripts/serve.mjs` detached at http://127.0.0.1:4173/demo/ (COOP/COEP); `make status|log|stop`; logs append to var/log/, SIGTERM exits 0.
- VERIFIED[build] `source tmp/emsdk/emsdk_env.sh && python3 scripts/build-engines.py --model virus-b --jobs 16 && bun run build` rebuilds from vendor/gearmulator; `scripts/vendor-diff.py` diffs it against the pristine archive.
- VERIFIED[firmware] `make firmware` unpacks firmware/*.zip|bin into input/{jp8000,virus-b}.bin by SHA-256; tests/firmware.test.ts, e2e pitch/rack and `make bench` read them.
- VERIFIED[receipts] after host or engine changes: `node scripts/qualify.mjs MODEL input/MODEL.bin PRIOR.json MODE evidence/…json` and `node tests/oracle/compare_controls.mjs …`, then `node scripts/check-release.mjs`.
- VERIFIED[qa] `make verify` runs source checks and opens a packed library and real Chromium worklet.
- VERIFIED[jp source] `make re-jp8000` (JP8000_OSS = a jp8000-firmware-oss checkout) traces input/jp8000.bin and writes output/re/jp8000/symbols.txt + facts.txt for that repository; an OSS image opens here with `allowUnverifiedFirmware: true`.
- VERIFIED[site] `make docs` builds docs/jl8000 (bundle + lib/, gitignored); `make start` serves it at http://127.0.0.1:4173/docs/jl8000/; `python3 docs/jl8000/browser_check.py output/e2e [--firmware input/jp8000.bin]` drives it (also in make e2e).
