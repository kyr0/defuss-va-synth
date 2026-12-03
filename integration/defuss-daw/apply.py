"""Install the VA track adapter into a NEW local copy of defuss-daw 0.2.2."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
SOURCE_ZIP_SHA256 = '4f4b21e205da8beae0a471f6bbd049c7c9698f9d88d1304a7ef51ad9b37a0f6c'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='Original 0.2.2 source ZIP or source checkout')
    parser.add_argument('destination', type=Path, help='New directory for the patched DAW')
    parser.add_argument('--synth', type=Path, default=HERE.parents[1], help='Built defuss-va-synth tree')
    args = parser.parse_args()
    src, dest = args.source.resolve(), args.destination.resolve()
    if dest.exists() or dest.is_relative_to(src):
        parser.error('Choose a new directory outside the source checkout.')
    if not (args.synth / 'dist' / 'index.js').is_file():
        parser.error('Build the VA project to generate dist first.')
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as temp:
        target = Path(temp) / 'defuss-daw'
        if src.is_file():
            if hashlib.sha256(src.read_bytes()).hexdigest() != SOURCE_ZIP_SHA256:
                parser.error('The archive does not match the verified defuss-daw 0.2.2 source ZIP.')
            with zipfile.ZipFile(src) as z:
                z.extractall(Path(temp))
            shutil.rmtree(target / 'dist', ignore_errors=True)
        else:
            if not (src / 'src' / 'audio.ts').is_file():
                parser.error('DAW source not found.')
            shutil.copytree(src, target, ignore=shutil.ignore_patterns(
                'node_modules', 'dist', '.git', '.env', 'tmp', 'var', 'input', 'output', '__pycache__'))
        metadata = json.loads((target / 'package.json').read_text())
        if (metadata['name'], metadata['version']) != ('defuss-daw', '0.2.2'):
            parser.error('The adapter targets defuss-daw 0.2.2.')
        subprocess.run(['git', 'apply', '--check', '--', str(HERE / 'daw-0.2.2.patch')], cwd=target, check=True)
        subprocess.run(['git', 'apply', '--', str(HERE / 'daw-0.2.2.patch')], cwd=target, check=True)
        va = target / 'src' / 'va-synth'
        runtime = va / 'runtime'
        runtime.mkdir(parents=True)
        shutil.copy2(HERE / 'track.ts', va / 'track.ts')
        for name in ('index.js', 'worker.js', 'worklet.js', 'je8086_engine.mjs', 'je8086_engine.wasm', 'osirus_engine.mjs', 'osirus_engine.wasm'):
            shutil.copy2(args.synth / 'dist' / name, runtime / name)
        for file in (HERE / 'assets').iterdir():
            shutil.copy2(file, runtime / file.name)
        for name in ('LICENSE','THIRD_PARTY.txt'):
            shutil.copy2(args.synth / name,runtime / name)
        shutil.copy2(args.synth / 'demo/assets/third-party.txt',runtime / 'BUNDLED-NOTICES.txt')
        shutil.copy2(HERE / 'examples/lumen-relay-v1.daw.json', target / 'examples')
        target.rename(dest)
    print(f'Created {dest}. Run npm ci, npm run build, then npm start in that directory.')


if __name__ == '__main__':
    main()
