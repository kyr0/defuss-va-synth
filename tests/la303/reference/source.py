"""Locate and verify the pristine Lemus files used for both independent native runners."""
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[2]
REV = "295a68f5f30896d67d532f4cdf606d0aaae00189"
SHA1 = "7a4236b2bc9a5cd4c80c63ca1a193e03becfcb4c"
FILES = (
    "machine.cpp", "machine.h", "midi.h", "oversampler.cpp", "oversampler.h",
    "solver_stats.h", "tempoclock.h", "trims.h", "ucom43.cpp", "ucom43.h",
    "voice.cpp", "voice.h",
)


def reference_source(path=None):
    core = path.resolve() if path else PROJECT / "vendor/lemus-tb303"
    if (core / "machines/tb303/core").is_dir():
        core = core / "machines/tb303/core"
    tree = sha256()
    for name in FILES:
        tree.update(name.encode() + b"\0" + sha256((core/name).read_bytes()).digest())
    if tree.hexdigest() != "d2155563e1e3f2db3762d64153d24f4befb04d7f56341145099c49cbd2550499":
        raise ValueError(f"{core}: expected the unchanged native sources from Lemus {REV}")
    return core
