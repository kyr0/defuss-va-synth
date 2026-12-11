# LA-303 ROM packing

```mermaid
flowchart LR
  C["controller.c"] --> F["build.py: parse and emit uCOM-43 instructions"]
  F --> O["optimize(): drop redundant loads"]
  O --> P["pack.py: share sequences, fold pointer updates"]
  P --> L["placement.py: ordering search"]
  L --> R["link: branch relaxation"]
  R --> S{"at most 2,000 bytes?"}
  S -->|yes| B["firmware/la303.bin"]
  F -. "verify.py: stream before optimize()" .-> V["check.cpp on the NEC core"]
  B -.-> V
```

The compiler emits native NEC instructions and symbolic branches. Before address relaxation, `pack.py` removes redundant loads and branches, folds pointer updates into the uCOM-43 memory operations, and shares repeated instruction sequences. A sequence ending in a skip uses RT or RTS to return the same decision to its caller. The linker keeps that call adjacent to the guarded instruction. The optimizer follows all reachable instruction/return-stack combinations from reset and admits a new subroutine only when every path fits the hardware's three return addresses. The frontend polls the interrupt latch with TIT. Dynamic jumps and interrupt handlers would require a different stack analysis.

Functions and extracted subroutines may be reordered only across unconditional control transfers. The linker measures each candidate ordering with full address relaxation. A bounded deterministic search favors frequent operations at the low-page CZP entry points and 64-byte JCP reachability. Candidate measurement returns a byte count. The ordinary final link checks the physical limit before emitting any bytes.

## Check the compiler against the linked ROM

From the repository root, after `make setup` and with a C++17 compiler installed (`make la303-check` runs it too):

```sh
tmp/venv/bin/python native/la303/romtools/verify.py --binary firmware/la303.bin
```

The check captures the C frontend's instructions before the optimizer and packing and executes them on the vendored NEC core. A second instance runs the linked mask ROM. Both start with seeded internal memory and receive the same external input changes on TIT boundaries. At each poll the checker compares every port transaction in order, all 128 internal RAM slots and all 3,072 external nibbles. It exercises 16 seeds for 4,096 polling intervals each, reports the number of source instruction entries visited and fails below 90 %. VERIFIED: the shipped ROM matches in all 589,384 port transactions with 1,871 of 1,998 entries visited. This isolates instruction and control-flow semantics from changes in cycle count. Real-time pin and audio comparisons run separately in the instrument's reference tests.

The executable-size limit remains the 2,000-byte user mask. The source stream and probe PC/return-stack tracking exist only inside this diagnostic executable. In the deployed synth, the controller executes directly on the µPD650C core using its native instruction fetch, skip and call instructions.
