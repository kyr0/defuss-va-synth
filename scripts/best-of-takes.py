"""Prints the takes of the free LT-8000 firmware's best-of as JSON, for scripts/best-of.mjs.

Usage: python3 scripts/best-of-takes.py   (JP8000_OSS names the jp8000-firmware-oss checkout)

The takes are the MIDI that jp8000-firmware-oss renders its demo recordings from: free/patches.py takes() for the
patterns of patches and performances, free/songs.py takes() for the demo songs. The best-of is the files in the
checkout's lt8000-oss-best-of/{patterns,songs}/, which its author chose by ear; their names (renders.py slug) pick the
takes. VERIFIED: the 45 pattern and 2 song files each match one take, and the two modules need only the standard
library and their siblings in free/.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

repo = Path(os.environ.get('JP8000_OSS') or '/nonexistent')
if not (repo / 'free' / 'patches.py').is_file():
    sys.exit('JP8000_OSS must name a jp8000-firmware-oss checkout (the folder with free/patches.py); set it in .env')
sys.path.insert(0, str(repo / 'free'))
import patches  # noqa: E402
import renders  # noqa: E402
import songs  # noqa: E402

best = repo / 'lt8000-oss-best-of'
chosen = {kind: {p.stem for p in (best / kind).glob('*.mp3')} for kind in ('patterns', 'songs')}
# An empty selection would write an empty best-of; the folder vanished once when jp8000-firmware-oss renamed it.
if not any(chosen.values()):
    sys.exit(f'no best-of recordings in {best}/patterns or {best}/songs')
events = lambda take: [[round(t, 4), *b] for t, b in take]  # noqa: E731
out = {'source': subprocess.check_output(['git', '-C', str(repo), 'rev-parse', 'HEAD'], text=True).strip(),
       'patterns': [], 'songs': []}
# takes() lists the 128 patches, then the performances: patches and performances are numbered apart.
for n, (name, category, number, seconds, take) in enumerate(patches.takes()):
    stem = f'{category}-{number:03d}-{renders.slug(name)}'
    if stem in chosen['patterns']:
        out['patterns'].append({'id': stem, 'name': name, 'category': category, 'number': number, 'seconds': seconds,
                                'kind': 'patch' if n < len(patches.PATCHES) else 'performance', 'events': events(take)})
for number, (title, take, seconds) in enumerate(songs.takes(), 1):
    stem = f'{number}-{renders.slug(title)}'
    if stem in chosen['songs']:
        out['songs'].append({'id': stem, 'name': title, 'number': number, 'seconds': seconds, 'events': events(take)})
missing = sorted(chosen['patterns'] - {p['id'] for p in out['patterns']}) + sorted(chosen['songs'] - {s['id'] for s in out['songs']})
if missing:
    sys.exit(f'best-of files without a take: {missing}')
json.dump(out, sys.stdout, separators=(',', ':'))
