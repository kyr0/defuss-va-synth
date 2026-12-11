# Project interface (defuss-vae layout): the same verbs for humans, agents and CI; `make` lists them with usage.
# Service: RUN = foreground command; stdout/stderr → var/log/$(NAME).*, pid → tmp/$(NAME).pid (both gitignored).
# test/coverage/lint/e2e exit 2 (UNKNOWN) until defined: the verifier runs them on every gate,
# and e2e must leave fresh files in output/ (the consumer's results or a Playwright report).
# Toolchain: new projects start on bun (JS/TS) or uv (Python); each placeholder names the default recipe.
# RUN e.g. `bun run src/index.ts` (bun loads .env) | `uv run --env-file .env python -m app`; apps log ISO-8601 UTC first, exit cleanly on SIGTERM.
NAME ?= defuss-va-synth
RUN  ?= node scripts/serve.mjs
N    ?= 50
export RUN
# Config: KEY=value lines of the gitignored .env reach every recipe and the app `start` runs. Make reads them, so
# `#` starts a comment and `$` must be `$$`; values needing either belong in the app's own .env loader.
-include .env
ENV_KEYS := $(shell sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' .env 2>/dev/null)
ifneq ($(ENV_KEYS),)
export $(ENV_KEYS)
endif
# Installer default dirs as a fallback (uv, bun, mise shims, rustup, go install, dotnet tools): shell recipes find tools
# setup just installed, while tools already on PATH keep precedence.
# The project venv (Playwright for the browser checks) comes first, so `make e2e` works from any shell.
export PATH := $(CURDIR)/tmp/venv/bin:$(PATH):$(HOME)/.local/bin:$(HOME)/.bun/bin:$(HOME)/.local/share/mise/shims:$(HOME)/.cargo/bin:$(HOME)/go/bin:$(HOME)/.dotnet/tools
# Zig as mise.toml pins it (make la303-engine, tests/la303/release.test.ts); another zig on PATH is a different compiler.
ZIG := $(or $(ZIG),$(shell mise which zig 2>/dev/null),zig)
export ZIG
LOG   = var/log/$(NAME)
PID   = tmp/$(NAME).pid
# Alive and ours: a pid file copied along with tmp/ from another checkout can name a live server of that checkout,
# so the process must also run in this directory (Linux /proc, else lsof).
OWNDIR = $$( { readlink /proc/$$(cat $(PID))/cwd || lsof -a -d cwd -p $$(cat $(PID)) -Fn | sed -n 's/^n//p'; } 2>/dev/null)
ALIVE = [ -f $(PID) ] && kill -0 "$$(cat $(PID))" 2>/dev/null && [ "$(OWNDIR)" = "$(CURDIR)" ]
# The URL from the newest `listening … url=…` line the service logged (after line $$n when n is set).
URL   = tail -n +$$(($${n:-0}+1)) $(LOG).stdout 2>/dev/null | sed -n 's/.* url=\([^ ]*\).*/\1/p' | tail -1
# The instrument sites' index from the same line (docs=), printed next to the URL.
DOCS  = tail -n +$$(($${n:-0}+1)) $(LOG).stdout 2>/dev/null | sed -n 's/.* docs=\([^ ]*\).*/ docs=\1/p' | tail -1

.PHONY: help setup start stop restart status log metrics firmware best-of docs bench test coverage lint e2e verify re-jp8000
.PHONY: ls101-rom ls101-engine ls101-oracle
.PHONY: la303-rom la303-check la303-engine la303-oracle la303-audio la303-evidence la303-disasm
.DEFAULT_GOAL := help

help: ## list the verbs with their usage (default goal)
	@awk -F':.*## ' '/^[a-zA-Z0-9_ -]+:.*## /{printf "  %-12s %s\n", $$1, $$2}' $(firstword $(MAKEFILE_LIST))

# Fresh clone or machine: tools pinned in mise.toml, official installers for a missing uv/bun, then exactly the
# locked deps. Only declared toolchains are touched, so an existing npm/poetry project is never migrated silently.
setup: ## install the mise.toml toolchain, locked dependencies and the Chromium integration driver
	mise install
	bun install --frozen-lockfile
	uv venv --allow-existing --python 3.12 tmp/venv
	uv pip install --python tmp/venv playwright==1.62.0 pycparser==3.0
	tmp/venv/bin/python -m playwright install chromium

# No service (library)? Replace start..log with one line: start stop restart status log: ; @echo "∅ $@: no service"
# Own process group (setsid, else job control) so stop reaps children too; redirected stdio keeps agent shells from hanging.
start: ## run RUN detached: pid in tmp/, stdout|stderr appended to var/log/
	@mkdir -p var/log tmp
	@if $(ALIVE); then echo "running pid=$$(cat $(PID)) url=$$($(URL))$$($(DOCS))"; exit 0; fi; \
	[ -n "$$RUN" ] || { echo "UNKNOWN[start] BC RUN unset"; exit 6; }; \
	n=$$(cat $(LOG).stdout 2>/dev/null | wc -l | tr -d ' '); \
	if command -v setsid >/dev/null 2>&1; then nohup setsid sh -c "$$RUN" >>$(LOG).stdout 2>>$(LOG).stderr </dev/null & \
	else set -m; nohup sh -c "$$RUN" >>$(LOG).stdout 2>>$(LOG).stderr </dev/null & set +m; fi; \
	echo $$! >$(PID); i=0; u=; \
	while $(ALIVE) && [ -z "$$u" ] && [ $$i -lt 50 ]; do sleep 0.1; i=$$((i+1)); u=$$($(URL)); done; \
	if $(ALIVE); then echo "running pid=$$(cat $(PID)) url=$${u:-UNKNOWN (see: make log)}$$($(DOCS))"; else echo "dead; see: make log"; exit 1; fi

stop: ## SIGTERM the service group, SIGKILL after 5 s
	@if $(ALIVE); then p=$$(cat $(PID)); kill -s TERM -- -$$p 2>/dev/null || kill -s TERM $$p; \
	i=0; while kill -0 $$p 2>/dev/null && [ $$i -lt 50 ]; do sleep 0.1; i=$$((i+1)); done; \
	kill -s KILL -- -$$p 2>/dev/null || true; fi; rm -f $(PID); echo stopped

restart: stop start ## stop, then start

# LSB codes (make prints them as Error N): 0 running, 1 dead with stale pid, 3 stopped.
status: ## running | dead (stale pid) | stopped, as LSB exit codes
	@if $(ALIVE); then echo "running pid=$$(cat $(PID)) url=$$($(URL))$$($(DOCS))"; \
	elif [ -f $(PID) ]; then echo "not running here: pid=$$(cat $(PID)) is dead or serves another checkout; see: make log"; exit 1; \
	else echo stopped; exit 3; fi

log: ## tail stdout and stderr logs (N=50 lines)
	@for f in $(LOG).stdout $(LOG).stderr; do [ -f $$f ] && { echo "== $$f"; tail -n $(N) $$f; }; done; \
	ls $(LOG).* >/dev/null 2>&1 || echo "∅ no logs for $(NAME)"

BROWSER_ARG = $(if $(CHROMIUM),--chromium "$(CHROMIUM)",)
metrics: ## show the two native-reference comparison receipts
	@cat evidence/jp-native-interp-parity.json evidence/virus-native-jit-parity.json
JP_ROM    ?= input/jp8000.bin
VIRUS_ROM ?= input/virus-b.bin
best-of: build ## rebuild demo/best-of.json: the free firmware's best-of takes (JP8000_OSS) and their gains on the bundled image
	node scripts/best-of.mjs
firmware: ## unpack the supported flash images from firmware/ (zip or raw, matched by SHA-256) into input/
	python3 scripts/firmware.py
bench: ## time the native-rate scores of both cores and check their PCM digests (JP_ROM, VIRUS_ROM; see firmware)
	@mkdir -p output
	node scripts/bench.mjs jp8000 "$(JP_ROM)" jit 3 output/jp-bench.json
	node scripts/bench.mjs jp8000 "$(JP_ROM)" desktop-jit 3 output/jp-desktop-bench.json
	node scripts/bench.mjs virus-b "$(VIRUS_ROM)" jit 3 output/virus-bench.json
test: docs ## run the real instrument, transport, demo and firmware-analysis tests
	bun run test
	python3 -W error::ResourceWarning -m unittest discover -s re/jp8000 -p 'test_*.py'
coverage: docs ## run the same behavior tests with Bun line coverage
	bun test --coverage ./tests ./demo/score.test.ts
lint: ## check application and test sources, then typecheck
	bun run lint
e2e: ## build, install in a clean consumer, test the real Chromium UI and worklet
	python3 scripts/e2e.py $(BROWSER_ARG)
verify: lint test coverage e2e release-check ## run the complete distributable-artifact check
engines: ## rebuild the two native cores from included source with Emscripten 5.0.4
	python3 scripts/build-engines.py
build: ## rebuild TypeScript, demo, worker, worklet and declarations
	bun run build

docs: build ## build the four static instrument sites under docs/
	node scripts/docs.mjs

re-jp8000: ## trace and list the JL8000 firmware into output/re/jp8000, with symbols.txt and facts.txt for jl8000-firmware-oss (JP_ROM, JP8000_OSS; needs tmp/emsdk)
	@test -f "$(JP8000_OSS)/disasm.py" || { echo "set JP8000_OSS in .env to a jl8000-firmware-oss checkout"; exit 1; }
	@mkdir -p tmp/re output/re/jp8000/esp
	. tmp/emsdk/emsdk_env.sh >/dev/null 2>&1 && em++ -std=c++20 -O2 -DNDEBUG -w -Ivendor/gearmulator/source/ronaldo -sNODERAWFS=1 \
	  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=134217728 -sENVIRONMENT=node -o tmp/re/h8decode.cjs re/jp8000/h8decode.cpp \
	  && python3 re/jp8000/probe-build.py --jobs 8 >tmp/re/probe-build.log
	node tmp/re/h8decode.cjs "$(JP_ROM)" > output/re/jp8000/h8decode.tsv
	@# MIDI, the front panel, the test and version modes (switches held from power-on), one window per event and a
	@# seeded random walk, in parallel.
	rm -rf output/re/jp8000/trace-events
	pids=; for s in midi panel boot:64,84,92 boot:89,73,142 events explore; do \
	  bun re/jp8000/trace.ts "$(JP_ROM)" tmp/re/probe/engine output/re/jp8000/trace-$$(echo $$s | tr ':,' '--') $$s >>tmp/re/trace.log & \
	  pids="$$pids $$!"; \
	done; for p in $$pids; do wait $$p || { echo "a trace failed; see tmp/re/trace.log"; exit 1; }; done
	bun re/jp8000/h8map.ts "$(JP_ROM)" output/re/jp8000/h8decode.tsv output/re/jp8000 \
	  output/re/jp8000/trace-midi,output/re/jp8000/trace-panel,output/re/jp8000/trace-boot-64-84-92,output/re/jp8000/trace-boot-89-73-142,output/re/jp8000/trace-events,output/re/jp8000/trace-explore
	for f in output/re/jp8000/trace-midi/esp/*.bin; do python3 "$(JP8000_OSS)/esp.py" $$f output/re/jp8000/esp/$$(basename $$f .bin).lst || exit 1; done
	JP8000_OSS="$(JP8000_OSS)" python3 re/jp8000/export-symbols.py output/re/jp8000 "$(JP_ROM)" output/re/jp8000/symbols.txt
	JP8000_OSS="$(JP8000_OSS)" python3 re/jp8000/facts.py output/re/jp8000 "$(JP_ROM)" output/re/jp8000/symbols.txt output/re/jp8000/facts.txt

release-check: build la303-check ## check source digests and qualify the exact public API and native modules
	node scripts/check-release.mjs
	tmp/venv/bin/python .vae/checks/la303-engine.py

ls101-rom: ## compile the independent controller C into the physical 2 KiB ROM
	tmp/venv/bin/python native/ls101/build_rom.py --output firmware/ls101.bin
ls101-engine: ls101-rom ## build engines/ls101_engine.wasm: the voice, the MCS-48 CPU and firmware/ls101.bin (emsdk clang)
	python3 scripts/build-ls101.py
LS101_ORACLE_ARGS = --lemus "$(LEMUS)" --reference "$(LS101_ORIGINAL_ROM)" --replacement firmware/ls101.bin
ls101-oracle: ## compare latch-relative state, elapsed-time state and all 32 key latencies on the Lemus board
	python3 tests/ls101/rom_compare.py $(LS101_ORACLE_ARGS) --out output/ls101-oracle/scans.json --scans --strict
	python3 tests/ls101/rom_compare.py $(LS101_ORACLE_ARGS) --out output/ls101-oracle/latch.json --boundary --strict
	python3 tests/ls101/rom_compare.py $(LS101_ORACLE_ARGS) --out output/ls101-oracle/wall.json
	python3 tests/ls101/timing.py $(LS101_ORACLE_ARGS) --out output/ls101-oracle/timing.json

la303-rom: ## compile the independent nibble C program to a 2 KiB NEC controller image
	tmp/venv/bin/python native/la303/firmware/build.py --output firmware/la303.bin
la303-check: ## rebuild the LA-303 ROM byte for byte and run its compiler stream against the linked ROM on the NEC core
	@mkdir -p output/la303
	tmp/venv/bin/python native/la303/firmware/build.py --output output/la303/la303.bin
	cmp output/la303/la303.bin firmware/la303.bin
	tmp/venv/bin/python native/la303/romtools/verify.py --binary firmware/la303.bin
la303-engine: la303-rom ## link the uCOM-43 board, circuit and libre ROM with Zig 0.14.1
	tmp/venv/bin/python scripts/build-la303.py --zig "$(ZIG)"
la303-oracle: ## compare the libre controller on the native board against the original-ROM measurements
	@mkdir -p output/la303
	tmp/venv/bin/python tests/la303/reference/controller.py --candidate firmware/la303.bin $(if $(LA303_ORIGINAL_ROM),--original "$(LA303_ORIGINAL_ROM)") --report output/la303/controller.json
la303-audio: ## render the complete native/WASM voice and factory-sequencer comparison
	@mkdir -p output/la303
	tmp/venv/bin/python tests/la303/reference/audio.py $(if $(LA303_ORIGINAL_ROM),--original "$(LA303_ORIGINAL_ROM)") --report output/la303/audio.json
la303-evidence: build ## re-measure the original/blank-ROM controls and the two-cycle preset comparison (needs LA303_ORIGINAL_ROM)
	@test -n "$(LA303_ORIGINAL_ROM)" || { echo "Set LA303_ORIGINAL_ROM to your original controller image (raw or MAME ZIP)"; exit 1; }
	@mkdir -p output/la303
	tmp/venv/bin/python tests/la303/reference/oracle_controls.py --original "$(LA303_ORIGINAL_ROM)" --report output/la303/oracle-controls.json
	uv run --script tests/la303/reference/preset_cycles.py --original "$(LA303_ORIGINAL_ROM)" --report output/la303/preset-cycles.json
la303-disasm: ## disassemble a supplied original controller binary or ZIP and check the decoder and musical behavior on the stock board
	@test -n "$(LA303_ORIGINAL_ROM)" || { echo "Set LA303_ORIGINAL_ROM to your raw 2,048-byte controller image"; exit 1; }
	@mkdir -p output/la303
	tmp/venv/bin/python native/la303/analysis/disassemble.py "$(LA303_ORIGINAL_ROM)" output/la303/original.asm
	tmp/venv/bin/python native/la303/analysis/verify.py --rom "$(LA303_ORIGINAL_ROM)"
