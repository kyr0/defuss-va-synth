"""Create a deterministic, content-named source ZIP from explicitly distributable paths."""
import argparse
import hashlib
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('destination', type=Path)
parser.add_argument('--label', default='full-source')
args = parser.parse_args()
args.destination.mkdir(parents=True, exist_ok=True)
allowed = {'.vae','plans','tests','src','native','scripts','engines','vendor','demo','integration','evidence','dist','types'}
filenames = {'package.json','bun.lock','tsconfig.json','tsconfig.build.json','mise.toml','Makefile','README.md','ARCH.md','VERIFICATION.md','AGENTS.md','LICENSE','THIRD_PARTY.txt','.env.example','.gitignore'}
files = sorted(p for p in root.rglob('*') if p.is_file() and not p.is_symlink() and (p.relative_to(root).parts[0] in allowed or p.relative_to(root).as_posix() in filenames) and not any(x in ('.git','node_modules','__pycache__','work','out','build','private') for x in p.relative_to(root).parts) and p.name != 'SWARM_STATUS.yaml' and p.suffix.lower() not in {'.bin','.rom','.syx','.pyc','.o','.a','.f32','.f32le'})
archive = args.destination / f'{args.label}.tmp'
with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=5) as z:
    for path in files:
        entry = zipfile.ZipInfo('defuss-va-synth/'+path.relative_to(root).as_posix(), (2026,12,2,12,0,0)); entry.compress_type=zipfile.ZIP_DEFLATED
        entry.external_attr = (0o100755 if path.stat().st_mode & 0o111 else 0o100644) << 16
        z.writestr(entry,path.read_bytes())
with archive.open('rb') as f: digest=hashlib.file_digest(f,'sha256').hexdigest()[:10]
name = args.destination / f'defuss-va-synth-0.1.0-{args.label}-20261202-{digest}.zip'
archive.replace(name)
with zipfile.ZipFile(name) as f:
    if f.testzip(): raise ValueError('ZIP CRC check failed')
print(name)
