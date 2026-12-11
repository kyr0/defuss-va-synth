"""Build the freestanding LA-303 WebAssembly reactor from the libre ROM and vendored circuit."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
EXPORTS = ("la_init", "la_render", "la_control", "la_tempo", "la_mode", "la_track",
           "la_key", "la_run", "la_clock", "la_sync", "la_midi", "la_panic", "la_ram",
           "la_set_ram", "la_rom_buffer", "la_load_rom", "la_state", "la_cpu_ram")


def build(zig, firmware, output):
    image = firmware.read_bytes()
    if len(image) != 2048:
        raise ValueError(f"{firmware} must contain exactly 2048 bytes")
    if hashlib.sha1(image).hexdigest() == "7a4236b2bc9a5cd4c80c63ca1a193e03becfcb4c":
        raise ValueError("The vendor firmware is a private test input. Load it via la_load_rom().")
    core = ROOT / "vendor/lemus-tb303"
    interface = ROOT / "native/la303/engine"
    output = output.resolve()
    output.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        work = Path(temp)
        rows = [", ".join(map(str, image[i:i + 32])) for i in range(0, len(image), 32)]
        (work / "la303-image.h").write_text(
            "static constexpr unsigned char la303Image[] = {\n" + ",\n".join(rows) + "\n};\n"
        )
        artifact = work / "engine.wasm"
        cmd = [zig, "c++", "-target", "wasm32-wasi", "-mexec-model=reactor", "-std=c++17",
               "-O3", "-fno-exceptions", "-fno-rtti", "-ffp-contract=off", "-fno-fast-math",
               "-I", work, "-I", core, interface / "engine.cpp", interface / "runtime.cpp",
               *(core / f"{stem}.cpp" for stem in ("machine", "ucom43", "voice", "oversampler")),
               *[f"-Wl,--export={name}" for name in EXPORTS],
               "-Wl,--strip-all", "-Wl,-z,stack-size=131072", "-Wl,--initial-memory=4194304", "-Wl,--max-memory=4194304",
               "-o", artifact]
        subprocess.run(cmd, check=True)
        # Real instantiation also checks that no unresolved WASI calls reached the browser.
        subprocess.run(["node", "--input-type=module", "-e",
                        "import{readFileSync}from'node:fs';"
                        "const w=new WebAssembly.Module(readFileSync(process.argv[1]));"
                        "if(WebAssembly.Module.imports(w).length)throw Error('Unexpected WASM imports');"
                        "new WebAssembly.Instance(w);", artifact], check=True)
        artifact.replace(output)
    print(f"{output.name} {output.stat().st_size} bytes, SHA-256 {hashlib.sha256(output.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zig", default="zig", help="Zig C++ compiler (qualified version 0.14.1)")
    parser.add_argument("--firmware", type=Path, default=ROOT / "firmware/la303.bin")
    parser.add_argument("--output", type=Path, default=ROOT / "engines/la303_engine.wasm")
    args = parser.parse_args()
    build(args.zig, args.firmware, args.output)
