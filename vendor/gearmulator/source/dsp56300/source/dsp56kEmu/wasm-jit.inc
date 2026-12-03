// Compiled as part of dsp.cpp. A collision only evicts a lookup-cache entry.
// The generated module cache de-duplicates complete opcodes. Fetching the actual
// word before lookup makes X/Y aliases and self-modifying P memory coherent.
#include <cstddef>
#include <cstring>
#include <emscripten/emscripten.h>

extern "C" int va_virus_compile(uint32_t, size_t, size_t, size_t, size_t, size_t, size_t, size_t);
extern "C" double va_virus_module_metric(int);

namespace {
using Translation = void (*)(dsp56k::DspRegs*, uint32_t);
using Multiply = int64_t (*)(dsp56k::DspRegs*, uint32_t);
struct Lookup {
    uint32_t tag = UINT32_MAX;
    Translation run = nullptr;
    dsp56k::TInstructionFunc move = nullptr;
    bool multiply = false;
};
constexpr unsigned lookupBits = 13;
Lookup virusJitCache[1u << lookupBits];
bool virusJitEnabled = true;
uint64_t loweredInstructions = 0, interpretedInstructions = 0, idleInstructions = 0, multiplyInstructions = 0, runInstructions = 0,
    blockInstructions = 0, blockCompiles = 0, blockCalls = 0, blockSkips = 0;
}

extern "C" EMSCRIPTEN_KEEPALIVE void va_virus_jit_mode(int enabled) {
    virusJitEnabled = enabled != 0;
}
extern "C" EMSCRIPTEN_KEEPALIVE double va_virus_jit_stat(int kind) {
    if (kind == 0 || kind == 5 || kind == 6) return va_virus_module_metric(kind);
    if (kind == 1) return static_cast<double>(loweredInstructions);
    if (kind == 2) return static_cast<double>(interpretedInstructions);
    if (kind == 3) return static_cast<double>(idleInstructions);
    if (kind == 4) return static_cast<double>(multiplyInstructions);
    if (kind == 7) return static_cast<double>(runInstructions);
    if (kind == 8) return static_cast<double>(blockInstructions);
    if (kind == 9) return static_cast<double>(blockCompiles);
    if (kind == 10) return static_cast<double>(blockCalls);
    if (kind == 11) return static_cast<double>(blockSkips);
    return 0;
}

#include "poll-loop.inc"

void dsp56k::DSP::execNormalWasm(TWord opcode) {
    if (virusJitEnabled) {
        if (m_wasmPoll.active || (opcode & 0xff0e20) == 0x050600)
            checkWasmPollLoop(opcode);
        const auto hash = (opcode * 2654435761u) >> (32 - lookupBits);
        auto& entry = virusJitCache[hash];
        if (entry.tag != opcode) {
            entry.tag = opcode;
            entry.run = nullptr;
            entry.move = nullptr;
            entry.multiply = false;
            if ((opcode & 0x81) == 0x80 && !Opcodes::isNonParallelOpcode(opcode)) {
                const auto* oi = m_opcodes.findParallelMoveOpcodeInfo(opcode);
                if (oi && oi->m_instruction != Ifcc && oi->m_instruction != Ifcc_U) {
                    entry.multiply = true;
                    if (oi->m_instruction != Move_Nop)
                        entry.move = resolvePermutation(oi->m_instruction, opcode);
                }
            }
            // Keep library calls out of unrelated arithmetic and memory opcodes.
            const bool candidate = entry.multiply || opcode == 0 || (opcode & 0xfff000) == 0x0c0000
                || (opcode & 0xfffc20) == 0x050c00 || (opcode & 0xe000ff) == 0x200000;
            if (candidate) {
                entry.run = reinterpret_cast<Translation>(va_virus_compile(opcode,
                    offsetof(DspRegs, pc), offsetof(DspRegs, r), offsetof(DspRegs, n),
                    offsetof(DspRegs, x), offsetof(DspRegs, y), offsetof(DspRegs, a), offsetof(DspRegs, b)));
            }
        }
        if (entry.run) {
            m_currentOpLen = 1;
            if (entry.multiply) {
                const bool ab = (opcode & 8) != 0;
                auto& dest = ab ? reg.b : reg.a;
                const auto before = dest;
                const int64_t raw = reinterpret_cast<Multiply>(entry.run)(&reg, pcCurrentInstruction);
                TReg56 after(raw);
                sr_z_update(after);
                sr_v_update(raw, after);
                sr_l_update_by_v();
                setCCRDirty(ab, after, CCR_E | CCR_U | CCR_N);
                // The parallel move reads old A/B. Match exec_parallel's
                // latch rule even if both destinations name the accumulator.
                if (entry.move) (this->*entry.move)(opcode);
                if (before != after || !entry.move) dest = after;
                ++multiplyInstructions;
            } else {
                entry.run(&reg, pcCurrentInstruction);
            }
            ++m_instructions;
            ++loweredInstructions;
            return;
        }
    } else {
        m_wasmPoll.active = false;
    }
    execOp(opcode);
}

namespace dsp56k { void dspExecNop(DSP*) noexcept; }

// Block compiler interface. Module.defussDspCompile(memory, descriptor, pc, out, classify) returns a Wasm function
// () -> i32 that executes a straight-line run of instructions starting at pc and returns how many it completed;
// 0 means its entry checks failed and nothing changed. out[0..1] receive its instruction and word counts.
EM_JS_DEPS(va_dsp_table, "$wasmTable,$wasmMemory");
// A compiled region serves every block start it contains, so several PCs can hold the same table slot; the
// slot is reference-counted and freed with its last holder.
EM_JS(int, va_dsp_compile_impl, (const uint32_t* desc, uint32_t pc), {
    const compile = Module['defussDspCompile'];
    if (!compile) return 0;
    const fn = compile(wasmMemory, desc, pc, Module['_va_dsp_classify'], Module['_va_dsp_backedge']);
    if (fn === false) return -2;
    if (!fn) return 0;
    let slots = Module['defussDspSlots'];
    if (!slots) Module['defussDspSlots'] = slots = { byFn: new Map(), bySlot: [], free: [] };
    let entry = slots.byFn.get(fn);
    if (!entry) {
        entry = { fn: fn, slot: slots.free.pop() || wasmTable.grow(1), refs: 0 };
        wasmTable.set(entry.slot, fn);
        slots.byFn.set(fn, entry);
        slots.bySlot[entry.slot] = entry;
    }
    entry.refs++;
    return entry.slot;
});
EM_JS(void, va_dsp_release_impl, (int slot), {
    const slots = Module['defussDspSlots'];
    const entry = slots.bySlot[slot];
    if (Module['defussDspRelease']) Module['defussDspRelease'](entry.fn);
    if (--entry.refs) return;
    slots.byFn.delete(entry.fn);
    slots.bySlot[slot] = undefined;
    wasmTable.set(slot, null);
    slots.free.push(slot);
});

namespace {
const dsp56k::Opcodes* virusClassifyOpcodes = nullptr;
// One byte per compiled region (descriptor word 28): the compiler sets it to retire a region whose code turned out
// to be patched at run time, and the region's entry guard then returns -1.
uint8_t virusRegionStale[65536];
}

// Classification for the block compiler from the interpreter's own opcode tables: (move << 8) | alu,
// 0xffff for anything the compiler must leave to the interpreter.
extern "C" EMSCRIPTEN_KEEPALIVE uint32_t va_dsp_classify(uint32_t op) {
    using namespace dsp56k;
    if (!virusClassifyOpcodes) return 0xffff;
    if (op == 0) return 0;
    if (Opcodes::isNonParallelOpcode(op)) {
        // Non-parallel instructions with a lowering: 0x10000 | kind.
        const auto* oi = virusClassifyOpcodes->findNonParallelOpcodeInfo(op);
        if (!oi) return 0xffff;
        switch (oi->m_instruction) {
        case Jcc_xxx: return 0x10001;
        case Jmp_xxx: return 0x10002;
        case Jcc_ea: return 0x10003;
        case Jmp_ea: return 0x10004;
        case Bcc_xxx: return 0x10005;
        case Bra_xxx: return 0x10006;
        case Bcc_xxxx: return 0x10007;
        case Bra_xxxx: return 0x10008;
        case Tcc_S1D1: return 0x10009;
        case Tcc_S1D1S2D2: return 0x1000a;
        case Tcc_S2D2: return 0x1000b;
        case Jsr_xxx: return 0x1000c;
        case Jsr_ea: return 0x1000d;
        case Jscc_xxx: return 0x1000e;
        case Rts: return 0x1000f;
        case Asl_ii: return 0x10010;
        case Asr_ii: return 0x10011;
        case Movex_Rnxxx: return 0x10012;
        case Movey_Rnxxx: return 0x10013;
        case Movex_Rnxxxx: return 0x10014;
        case Movey_Rnxxxx: return 0x10015;
        case Add_xx: return 0x10016;
        case Add_xxxx: return 0x10017;
        case Sub_xx: return 0x10018;
        case Sub_xxxx: return 0x10019;
        case Cmp_xxS2: return 0x1001a;
        case Cmp_xxxxS2: return 0x1001b;
        default: return 0xffff;
        }
    }
    const auto* move = virusClassifyOpcodes->findParallelMoveOpcodeInfo(op);
    if (!move) return 0xffff;
    uint32_t m;
    switch (move->m_instruction) {
    case Move_Nop: m = 0; break;
    case Movexy: m = 1; break;
    case Movex_ea: m = 2; break;
    case Movey_ea: m = 3; break;
    case Movexr_ea: m = 4; break;
    case Moveyr_ea: m = 5; break;
    case Mover: m = 6; break;
    case Move_xx: m = 7; break;
    case Movel_ea: m = 8; break;
    case Movex_aa: m = 9; break;
    case Movey_aa: m = 10; break;
    case Move_ea: m = 11; break;
    case Ifcc: m = 12; break;
    case Ifcc_U: m = 13; break;
    default: return 0xffff;
    }
    uint32_t a = 0;
    if (op & 0xff) {
        const auto* alu = virusClassifyOpcodes->findParallelAluOpcodeInfo(op);
        if (!alu) return 0xffff;
        switch (alu->m_instruction) {
        case Mpy_S1S2D: case Mpyr_S1S2D: case Mac_S1S2: case Macr_S1S2: a = 1; break;
        case Add_SD: a = 2; break;
        case Sub_SD: a = 3; break;
        case Tfr: a = 4; break;
        case Cmp_S1S2: a = 5; break;
        case Tst: a = 6; break;
        case Neg: a = 7; break;
        case Abs: a = 8; break;
        case Clr: a = 9; break;
        case Asl_D: a = 10; break;
        case Asr_D: a = 11; break;
        case Lsl_D: a = 12; break;
        case Lsr_D: a = 13; break;
        default: return 0xffff;
        }
    }
    return m << 8 | a;
}

void dsp56k::DSP::wasmReleaseBlock(WasmRunOp& _run) {
    if (_run.block > 0) va_dsp_release_impl(_run.block);
    _run.block = 0;
}

void dsp56k::DSP::wasmCompileBlock(TWord _pc, WasmRunOp& _run) {
    auto& d = m_wasmBlockDesc;
    if (!d[0]) {
        virusClassifyOpcodes = &m_opcodes;
        const auto at = [](const void* _p) { return static_cast<uint32_t>(reinterpret_cast<uintptr_t>(_p)); };
        d = {at(&reg.x), at(&reg.y), at(&reg.a), at(&reg.b), at(&reg.r[0]), at(&reg.n[0]), at(&reg.m[0]),
             at(&reg.mMask[0]), at(&reg.mModulo[0]), at(&reg.sr), at(&reg.pc), at(&ccrCache.ab), at(&ccrCache.alu),
             at(&ccrCache.dirty), at(mem.getMemAreaPtr(MemArea_X)), at(mem.getMemAreaPtr(MemArea_Y)),
             at(mem.getMemAreaPtr(MemArea_P)), mem.getBridgedMemoryAddress(), mem.size(MemArea_X), mem.size(MemArea_P),
             static_cast<uint32_t>(SR_S0 | SR_S1 | SR_SC | SR_DM | SR_SA | SR_SM | SR_RM),
             at(&reg.sp), at(&reg.sc), at(&reg.ss[0]), at(&reg.la), at(&reg.lc), static_cast<uint32_t>(SR_LF), 1, at(virusRegionStale), at(&m_wasmRegionWrote), at(this)};
    }
    const int block = va_dsp_compile_impl(d.data(), _pc);
    // -2: the compiler deferred this region (real-time pacing); the fast loop asks again 32 passes later.
    if (block == -2) { _run.block = 0; _run.count = 32; return; }
    ++_run.compiles;
    _run.block = block;
    if (_run.block > 0) ++blockCompiles;
    else _run.block = -1;
}

// execRunWasm adds a region's instructions to m_instructions after it returns; the check runs as if they had
// already been counted, at the Bcc, with PC past it as when the fast loop steps it.
uint32_t dsp56k::DSP::wasmBackedge(uint32_t _done, TWord _pc) {
    const auto start = m_instructions;
    m_instructions += _done;
    pcCurrentInstruction = _pc;
    reg.pc.var = _pc + 1;
    checkWasmPollLoop(mem.get(MemArea_P, _pc));
    const auto skipped = static_cast<uint32_t>(m_instructions - start - _done);
    m_instructions = start;
    return skipped;
}
extern "C" EMSCRIPTEN_KEEPALIVE uint32_t va_dsp_backedge(uint32_t dsp, uint32_t done, uint32_t pc) {
    return reinterpret_cast<dsp56k::DSP*>(static_cast<uintptr_t>(dsp))->wasmBackedge(done, pc);
}

// Instructions that execRunWasm leaves to exec(): hardware loop set-up and REP manipulate the loop
// registers and the instruction counter themselves, and WAIT/STOP run the peripherals.
bool dsp56k::DSP::wasmRunnable(TWord opcode) const {
    if (!Opcodes::isNonParallelOpcode(opcode)) return true;
    const auto* oi = m_opcodes.findNonParallelOpcodeInfo(opcode);
    if (!oi) return false;
    switch (oi->m_instruction) {
    case Do_ea: case Do_aa: case Do_xxx: case Do_S: case DoForever:
    case Dor_ea: case Dor_aa: case Dor_xxx: case Dor_S: case DorForever: case Enddo:
    case Rep_ea: case Rep_aa: case Rep_xxx: case Rep_S:
    case Wait: case Stop: case Reset: case Illegal: case Debug: case Debugcc: case Trap: case Trapcc:
        return false;
    default:
        return true;
    }
}

// Runs instructions exactly as consecutive exec() calls would, without their per-call fetch, JIT lookup and
// dispatch overhead. It stops before any instruction for which exec() would call a non-trivial interrupt
// function or reach the peripheral clock, and after any peripheral access. Returns the number executed.
uint64_t dsp56k::DSP::execRunWasm() {
    if (!virusJitEnabled) return 0;
    const auto interruptFunc = m_interruptFunc;
    uint64_t limit;
    if (interruptFunc == m_execPeripheralsFunc) limit = perif[0]->getTargetClock();
    else if (interruptFunc == &dspExecNop) limit = UINT64_MAX;
    else return 0;
    if (m_wasmRunOps.size() != m_opcodeCache.size()) m_wasmRunOps.assign(m_opcodeCache.size(), {});
    const auto size = static_cast<TWord>(m_opcodeCache.size());
    const TWord* const p = mem.getMemAreaPtr(MemArea_P);
    const auto accesses = m_wasmPeriphAccesses;
    const auto start = m_instructions;
    while (m_instructions < limit) {
        const TWord pc = reg.pc.var;
        if (pc + 1 >= size) break;
        const TWord op = p[pc];
        auto& run = m_wasmRunOps[pc];
        if (run.op != op) {
            wasmReleaseBlock(run);
            run = {};
            run.op = op;
            run.fast = wasmRunnable(op);
        }
        if (!run.fast) break;
        // Regions also run while the polling-loop tracker is armed: they set m_wasmRegionWrote on any memory or
        // stack write that changed a value, and the tracker only skips after an iteration without one.
        if (run.block > 0) {
            // A region runs at most `budget` instructions, so it stops wherever exec() would have reached the
            // peripheral clock. It checks its own words, mode bits and loop registers and returns -1 if they changed.
            const auto budget = static_cast<uint32_t>(std::min<uint64_t>(limit - m_instructions, 0x7fffffff));
            const auto n = reinterpret_cast<uint32_t (*)(uint32_t, uint32_t)>(run.block)(budget, 0);
            ++blockCalls;
            if (n == 0xffffffff) {
                wasmReleaseBlock(run);
                run.count = 0;
                if (run.compiles >= 8) run.block = -1;
            } else if (n == 0xfffffffe) {
                // The guest rewrote code the region holds: compile again now, from the current words.
                wasmReleaseBlock(run);
                if (run.compiles >= 8) run.block = -1;
                else wasmCompileBlock(pc, run);
                ++blockSkips;
            } else if (n) {
                m_instructions += n;
                blockInstructions += n;
                if (sr_test_noCache(SR_LF) && reg.pc.var == reg.la.var + 1) {
                    if (reg.lc.var <= 1) do_end();
                    else { --reg.lc.var; setPC(hiword(reg.ss[ssIndex()])); }
                }
                continue;
            } else {
                ++blockSkips;
            }
        } else if (run.block == 0 && ++run.count >= 64) {
            wasmCompileBlock(pc, run);
        }
        pcCurrentInstruction = pc;
        m_opWordB = p[pc + 1];
        reg.pc.var = pc + 1;
        m_currentOpLen = 1;
        // execNormalWasm's polling-loop check, before the instruction executes; a skip advances the clock.
        if (m_wasmPoll.active || (op & 0xff0e20) == 0x050600) checkWasmPollLoop(op);
        (this->*m_opcodeCache[pc].op)(op);
        ++m_instructions;
        if (sr_test_noCache(SR_LF) && reg.pc.var == reg.la.var + 1) {
            if (reg.lc.var <= 1) do_end();
            else { --reg.lc.var; setPC(hiword(reg.ss[ssIndex()])); }
        }
        if (m_wasmPeriphAccesses != accesses || m_interruptFunc != interruptFunc) break;
    }
    runInstructions += m_instructions - start;
    return m_instructions - start;
}
