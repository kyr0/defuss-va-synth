"""Build an instrumented LT-8000 engine for firmware analysis; vendor/ stays untouched.

Copies vendor/gearmulator to WORK/src, applies the probe patches below (each must match exactly once), builds the
je8086_engine target and copies it to WORK/engine. The probe engine adds, per ROM byte, a flag byte:
  1 instruction start executed, 8 read (data or fetch), 16 IRQ entry, 32 read outside the executing instruction
  (a data read, also of code bytes)
and exports va_re_trace_ptr(), va_re_h8_memory() (the H8 address space), va_re_edges_dump(ptr, cap), which
copies every observed (instruction, successor, count << 1 | call flag) triple, va_re_edges_clear(), and
va_re_press / va_re_fader for the panel.
Usage: source tmp/emsdk/emsdk_env.sh && python3 re/jp8000/probe-build.py [--work tmp/re/probe] [--jobs 16]

VERIFIED: patching a copy keeps vendor/ and the shipped engines byte-identical to their recorded rebuild
(evidence/clean-engine-build.json); each patch must match exactly once, so an upstream change fails loudly.
VERIFIED: counting in the edge map gives iterations per entry for 479 loops of v1.05 (facts.py) without a second,
per-instruction counter array.
"""
import argparse
import shutil
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--work', type=Path, default=root / 'tmp/re/probe')
parser.add_argument('--jobs', type=int, default=8)
args = parser.parse_args()
work = args.work.resolve()
src, build, engine = work / 'src', work / 'build', work / 'engine'

# rsync -a would keep vendor mtimes and let Ninja link stale objects (see .vae/MEMORY.md [tmp/probe]).
src.mkdir(parents=True, exist_ok=True)
subprocess.run(['rsync', '-r', '--checksum', '--delete', f'{root}/vendor/gearmulator/', f'{src}/'], check=True)

PATCHES = {
    'source/ronaldo/h8s/h8s.hpp': [
        ('#include <string.h>\n',
         ('#include <string.h>\n#include <unordered_map>\n'
         '// re/jp8000 instrumentation: flags per ROM byte and control transfers, read by re/jp8000/trace.ts\n'
         'inline uint8_t va_re_trace[0x80000];\n'
         'inline std::unordered_map<uint64_t, uint32_t> va_re_edges;\n'
         'inline class h8state* va_re_h8 = nullptr;\n')),
        ('\tunsigned long long pending_irqs {0};\n',
         '\tunsigned long long pending_irqs {0};\n\tint re_start {-1}; uint32 re_sp {0};\n'),
        ('\tvoid boot()\n\t{\n', '\tvoid boot()\n\t{\n\t\tva_re_h8 = this;\n'),
        # Instructions are at most 10 bytes: a read beyond that window from the executing one is data.
        ('\tint8 read8(int from) {\n\t\tfrom&=0xffffff;\n',
         ('\tint8 read8(int from) {\n\t\tfrom&=0xffffff;\n'
         '\t\tif (from < 0x80000) va_re_trace[from] |= (from < re_start || from >= re_start + 10) ? 40 : 8;\n')),
        ('\t\t\t\tpc = loadPCFrom(which << 2);\t// Offset for TRAP calls is 0x20 + 4 * trap number.\n',
         ('\t\t\t\tpc = loadPCFrom(which << 2);\t// Offset for TRAP calls is 0x20 + 4 * trap number.\n'
         '\t\t\t\tif (pcoff(pc) < 0x80000) va_re_trace[pcoff(pc)] |= 16;\n')),
        ('\t\tif (((long long)pc)&1) pc--;\t// ALWAYS mask off the bottom bit when loading short or int.\n',
         ('\t\tif (((long long)pc)&1) pc--;\t// ALWAYS mask off the bottom bit when loading short or int.\n'
         '\t\tif (execute) { re_start = pcoff(pc); re_sp = getSP(); if (re_start < 0x80000) va_re_trace[re_start] |= 1; }\n')),
        # Every distinct (instruction, successor) pair with its count in bits 1-31; trace.ts keeps those whose
        # successor is not the next instruction. Bit 0 marks a successor reached with SP 4 lower, as JSR, BSR and
        # TRAPA leave it.
        ('\tvoid step()\n\t{\n\t\tpc = handle_instr(pc);\n\t}\n',
         ('\tvoid step()\n\t{\n\t\tpc = handle_instr(pc);\n'
         '\t\tif (re_start >= 0) { uint32_t& e = va_re_edges[(uint64_t(re_start) << 24) | uint32_t(pcoff(pc))];\n'
         '\t\t\te = (e + 2) | (getSP() == re_sp - 4 ? 1u : 0u); }\n'
         '\t}\n')),
    ],
    # Panel access for the trace: switches and faders are private members of the board.
    'source/ronaldo/je8086/jeLib/je8086.h': [
        ('\tclass Je8086\n\t{\n\tpublic:\n',
         ('\tclass Je8086\n\t{\n\tpublic:\n'
         '\t\tvoid rePress(int _switch, bool _down) { ports.press(_switch, _down); }\n'
         '\t\tvoid reFader(int _fader, int _value) { faders.setFader(_fader, _value); }\n')),
    ],
    'source/ronaldo/je8086/jeLib/je8086.cpp': [
        ('namespace jeLib\n{\n\tJe8086::Je8086(',
         ('namespace jeLib { class Je8086; }\nextern jeLib::Je8086* va_re_board;\n'
         'namespace jeLib\n{\n\tJe8086::Je8086(')),
        ('\t{\n\t\tif (_romData.empty())', '\t{\n\t\tva_re_board = this;\n\t\tif (_romData.empty())'),
    ],
    # The bridge's MIDI parser drops single-byte system messages; pass real-time bytes (F8-FF) on, so the trace's
    # clock, start, stop and active-sensing windows reach the firmware.
    'source/wasmApi/gearmulator_wasm_api.cpp': [
        ('            } else {\n                pos++; // skip unknown\n            }\n',
         ('            } else if (status >= 0xF8) {\n'
          '                data->midiInQueue.emplace_back(synthLib::MidiEventSource::Host, status);\n'
          '                pos++;\n'
          '            } else {\n                pos++; // skip unknown\n            }\n')),
    ],
    'source/wasmApi/je8086_wasm.cpp': [
        ('#endif // GMR_BUILD_JE8086\n',
         ('extern "C" EMSCRIPTEN_KEEPALIVE uint8_t* va_re_trace_ptr() { return va_re_trace; }\n'
         'extern "C" EMSCRIPTEN_KEEPALIVE uint8_t* va_re_h8_memory() { return va_re_h8 ? va_re_h8->memory : nullptr; }\n'
         '// Writes (source, target, call flag) triples; returns the number of edges, which may exceed cap.\n'
         'extern "C" EMSCRIPTEN_KEEPALIVE int va_re_edges_dump(uint32_t* out, int cap) {\n'
         '\tint n = 0;\n'
         '\tfor (const auto& [key, flags] : va_re_edges) { if (n < cap) { out[3*n] = uint32_t(key >> 24); out[3*n+1] = uint32_t(key & 0xffffff); out[3*n+2] = flags; } n++; }\n'
         '\treturn n;\n}\n'
         'extern "C" EMSCRIPTEN_KEEPALIVE void va_re_edges_clear() { va_re_edges.clear(); }\n'
         'jeLib::Je8086* va_re_board = nullptr;\n'
         'extern "C" EMSCRIPTEN_KEEPALIVE void va_re_press(int s, int down) { if (va_re_board) va_re_board->rePress(s, down != 0); }\n'
         'extern "C" EMSCRIPTEN_KEEPALIVE void va_re_fader(int f, int value) { if (va_re_board) va_re_board->reFader(f, value); }\n'
         '#endif // GMR_BUILD_JE8086\n')),
        ('#include "gearmulator_wasm_api.h"\n', '#include "gearmulator_wasm_api.h"\n#include <emscripten.h>\n#include "ronaldo/h8s/h8s.hpp"\n#include "ronaldo/je8086/jeLib/je8086.h"\n'),
    ],
}
for relative, edits in PATCHES.items():
    path = src / relative
    text = path.read_text()
    for old, new in edits:
        count = text.count(old)
        if count != 1:
            raise SystemExit(f'{relative}: expected one match, found {count}: {old[:60]!r}')
        text = text.replace(old, new)
    path.write_text(text)
    path.touch()
shutil.copyfile(root / 'vendor/gearmulator/source/synthLib/buildconfig.h', src / 'source/synthLib/buildconfig.h')

def run(cmd):
    subprocess.run(cmd, check=True)
run(['emcmake', 'cmake', '-S', src, '-B', build, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release',
     '-DCMAKE_POLICY_VERSION_MINIMUM=3.10', '-DCMAKE_CXX_STANDARD=17', '-DASMJIT_NO_JIT=ON',
     '-DASMJIT_NO_CUSTOM_FLAGS=ON', '-DSYNTHLIB_DEMO_MODE=OFF'])
run(['cmake', '--build', build, '--target', 'je8086_engine', '-j', str(args.jobs)])
engine.mkdir(exist_ok=True)
for old, new in (('js', 'mjs'), ('wasm', 'wasm')):
    shutil.copyfile(build / 'source/wasmApi' / f'je8086_engine.{old}', engine / f'je8086_engine.{new}')
print(f'Probe engine in {engine}')
