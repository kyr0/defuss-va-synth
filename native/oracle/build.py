"""Build the native Linux reference renderer from the included μcor source."""
import argparse
from pathlib import Path
import shutil
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="directory containing extracted Gearmulator source")
    parser.add_argument("build", type=Path, help="private build directory dedicated to this source version")
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--target", choices=("jp", "virus", "both"), default="both")
    parser.add_argument("--esp-interpreter", action="store_true", help="select the native C++ ESP interpreter")
    args = parser.parse_args()
    original = args.source.resolve()
    root = args.build.resolve()
    source = root / "source"
    root.mkdir(parents=True, exist_ok=True)
    if not source.exists():
        shutil.copytree(original, source)
        # Native CMake configuration evaluates this GUI-only interface target.
        gui = source / "source/3rdparty/CMakeLists.txt"
        gui.write_text(gui.read_text().replace("target_include_directories(rmlui_core PUBLIC",
                                              "target_include_directories(rmlui_core INTERFACE"))

    board = Path("source/ronaldo/je8086/jeLib/je8086devices.h")
    contents = (original / board).read_text()
    if args.esp_interpreter:
        if contents.count("#ifdef __EMSCRIPTEN__") != 1:
            raise RuntimeError("Unexpected μcor board revision")
        contents = contents.replace("#ifdef __EMSCRIPTEN__", "#if 1 // native ESP interpreter control")
    if (source / board).read_text() != contents:
        (source / board).write_text(contents)

    config = ["cmake", "-S", str(Path(__file__).parent.resolve()), "-B", str(root / "obj"),
              "-G", "Ninja", "-DGEARMULATOR_SOURCE=" + str(source), "-DCMAKE_BUILD_TYPE=Release",
              "-DCMAKE_POLICY_VERSION_MINIMUM=3.10"]
    subprocess.run(config, check=True)
    targets = ("jp", "virus") if args.target == "both" else (args.target,)
    for target in targets:
        subprocess.run(["cmake", "--build", str(root / "obj"), "--target", "oracle-" + target,
                        "-j", str(args.jobs)], check=True)


if __name__ == "__main__":
    main()
