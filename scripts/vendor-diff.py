"""Print the local changes in vendor/gearmulator as a unified diff against the pristine upstream archive.

VERIFIED: the archive is the pinned source native/oracle builds unchanged as the reference.
"""
import difflib
from pathlib import Path
import sys
import tarfile

root = Path(__file__).resolve().parents[1]
tree = root / 'vendor/gearmulator'
with tarfile.open(root / 'vendor/gearmulator-2.2.2-ucor-source.tar.xz', 'r:xz') as tar:
    pristine = {m.name.removeprefix('gearmulator/'): m for m in tar if m.isfile()}
    for path in sorted(p for p in tree.rglob('*') if p.is_file()):
        rel = path.relative_to(tree).as_posix()
        new = path.read_bytes()
        old = tar.extractfile(pristine[rel]).read() if rel in pristine else b''
        if old == new:
            continue
        if rel not in pristine:
            print(f'Only in vendor/gearmulator: {rel}')
            continue
        sys.stdout.writelines(difflib.unified_diff(old.decode('latin1').splitlines(True), new.decode('latin1').splitlines(True),
                                                   f'a/{rel}', f'b/{rel}'))
