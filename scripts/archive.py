"""Create a deterministic, content-named source ZIP from explicitly distributable paths."""
import argparse
import hashlib
import json
import datetime
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('destination', type=Path)
parser.add_argument('--label', default='full-source')
args = parser.parse_args()
args.destination.mkdir(parents=True, exist_ok=True)
allowed = {'.vae','plans','tests','src','native','scripts','engines','vendor','demo','integration','evidence','dist','types','docs','re'}
filenames = {'package.json','bun.lock','tsconfig.json','tsconfig.build.json','mise.toml','Makefile','README.md','ARCH.md','VERIFICATION.md','AGENTS.md','LICENSE','THIRD_PARTY.txt','.env.example','.gitignore'}
# The firmware a source archive may carry: the free images and their notes, never a vendor image.
# VERIFIED: (2026-12-13, an archive of this tree) it holds firmware/vaccine-b-free.bin and its site copy and no vendor image.
public_firmware = {'firmware/la303.bin', 'docs/la303/lib/la303.bin', 'firmware/ls101.bin', 'docs/ls101/lib/ls101.bin', 'firmware/README.md', 'firmware/jp8000-free.bin', 'docs/jl8000/lib/jp8000-free.bin', 'firmware/vaccine-b-free.bin', 'docs/vaccine_b/lib/vaccine-b-free.bin'}
files = sorted(p for p in root.rglob('*') if p.is_file() and not p.is_symlink() and (p.relative_to(root).parts[0] in allowed or p.relative_to(root).as_posix() in filenames | public_firmware) and not any(x in ('.git','node_modules','__pycache__','work','out','build','private') for x in p.relative_to(root).parts) and p.name not in {'SWARM_STATUS.yaml', '.DS_Store'} and (p.relative_to(root).as_posix() in public_firmware or p.suffix.lower() not in {'.bin','.rom','.ic8','.syx','.pyc','.o','.a','.f32','.f32le'}))
archive = args.destination / f'{args.label}.tmp'
with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=5) as z:
    for path in files:
        entry = zipfile.ZipInfo('defuss-va-synth/'+path.relative_to(root).as_posix(), (2026,12,2,12,0,0)); entry.compress_type=zipfile.ZIP_DEFLATED
        entry.external_attr = (0o100755 if path.stat().st_mode & 0o111 else 0o100644) << 16
        z.writestr(entry,path.read_bytes())
with archive.open('rb') as f: digest=hashlib.file_digest(f,'sha256').hexdigest()[:10]
date = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d')
version = json.loads((root/'package.json').read_text())['version']
name = args.destination / f'defuss-va-synth-{version}-{args.label}-{date}-{digest}.zip'
archive.replace(name)
with zipfile.ZipFile(name) as f:
    if f.testzip(): raise ValueError('ZIP CRC check failed')
print(name)
