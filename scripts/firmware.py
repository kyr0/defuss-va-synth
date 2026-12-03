"""Unpack the supported flash images from firmware/ (zip archives or raw dumps) into input/.

VERIFIED: images are recognized by SHA-256 only, never by file name. Neither folder is published: both are gitignored and
outside package.json "files". Usage: python3 scripts/firmware.py [source-dir] [output-dir]
"""
from pathlib import Path
import hashlib, sys, zipfile

root = Path(__file__).resolve().parents[1]
source = Path(sys.argv[1]) if len(sys.argv) > 1 else root / 'firmware'
target = Path(sys.argv[2]) if len(sys.argv) > 2 else root / 'input'
# The revisions src/device.ts accepts.
SUPPORTED = {
    'd2c7f2ccf457553c5c05b2095a187f700e481c67a4bbde1ef793f5241f7d3061': 'jp8000.bin',
    '7cced72a1465feca71163117934082386da5799eedd48150be2fa6e00962242f': 'virus-b.bin',
}
SIZE = 524288


def candidates(path: Path):
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as archive:
            for info in archive.infolist():
                if info.file_size == SIZE:
                    yield f'{path.name}:{info.filename}', archive.read(info)
    elif path.stat().st_size == SIZE:
        yield path.name, path.read_bytes()


if not source.is_dir():
    sys.exit(f'{source} does not exist; put the JP-8000 and Virus B flash images (or zip archives of them) there')
found = {}
for path in sorted(p for p in source.iterdir() if p.is_file()):
    for name, data in candidates(path):
        name_out = SUPPORTED.get(hashlib.sha256(data).hexdigest())
        if name_out and name_out not in found:
            target.mkdir(exist_ok=True)
            (target / name_out).write_bytes(data)
            found[name_out] = name
for name_out in SUPPORTED.values():
    print(f'{target.name}/{name_out}: ' + (f'from {found[name_out]}' if name_out in found else 'not found'))
sys.exit(0 if found else 1)
