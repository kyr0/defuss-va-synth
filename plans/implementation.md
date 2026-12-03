# Firmware-backed implementation, 2 December 2026

The ESP JIT is a first-release requirement. Use a dynamic Wasm compiler inside the synthesizer worker. Two user-supplied 512 KiB firmware files are private fixtures. ZIP source, built assets and sanitized evidence at each milestone. No firmware, initialized RAM, factory bank or personal data in deliverables.

| Unit | Private worktree | Owned files and boundary | Target |
|---|---|---|---|
| ESP | project.wt/esp | native/esp and src/jit; hook JE chip execution and program invalidation; expose trace and interpreter differential | first device proof |
| Audio | project.wt/audio | src/transport; independent worker/worklet host, ringbuf.js + SAB, shared offline session | first worklet proof |
| Demo | project.wt/demo | demo/; defuss component and UI using public host methods | first browser interaction |
| Virus | project.wt/virus | native/virus and tests/virus; diagnose actual boot/MIDI on the published core and implement DSP56300 dynamic recompilation | first Virus note |
| Oracle | project.wt/oracle | native/oracle and tests/oracle; native Linux device PCM with same firmware/revision | independent evidence |
| Integration | project | common device ABI, SRC, browser package, clean consumer and verification | delivery |

Prove each unit, then tick its code/evidence checkpoint, run verify, review and docs on the integrated tree. Filesystem ownership and explicit interfaces govern integration; source must be persisted separately from the private fixtures.
