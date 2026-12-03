"""Rebuild both distributed Wasm engines from the vendored, locally modified Gearmulator subset.

VERIFIED: a fresh --work directory reproduces the shipped engines byte for byte (evidence/clean-engine-build.json).
"""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--work', type=Path, default=root / 'tmp/engines/build')
parser.add_argument('--jobs', type=int, default=3)
parser.add_argument('--model', choices=['all', 'jp8000', 'virus-b'], default='all')
args = parser.parse_args()
if args.jobs < 1:
    parser.error('--jobs must be positive')
if not shutil.which('emcmake') or not shutil.which('ninja'):
    parser.error('Activate Emscripten 5.0.4 and install CMake and Ninja first')
if '5.0.4' not in subprocess.check_output(['emcc','--version'],text=True).splitlines()[0]:
    parser.error('This release was built with Emscripten 5.0.4')
source, build = root/'vendor/gearmulator', args.work.resolve()
def run(cmd):
    subprocess.run(cmd, check=True)
# Ninja rebuilds only what changed since the last run in the same work directory.
run(['emcmake','cmake','-S',source,'-B',build,'-G','Ninja','-DCMAKE_BUILD_TYPE=Release',
     '-DCMAKE_POLICY_VERSION_MINIMUM=3.10','-DCMAKE_CXX_STANDARD=17','-DASMJIT_NO_JIT=ON',
     '-DASMJIT_NO_CUSTOM_FLAGS=ON','-DSYNTHLIB_DEMO_MODE=OFF'])
targets = {'jp8000':'je8086_engine','virus-b':'osirus_engine'}
names = list(targets.values()) if args.model=='all' else [targets[args.model]]
run(['cmake','--build',build,'--target',*names,'-j',str(args.jobs)])
dest = root/'engines'
dest.mkdir(exist_ok=True)
for target in names:
    for old,new in (('js','mjs'),('wasm','wasm')):
        shutil.copyfile(build/'source/wasmApi'/f'{target}.{old}',dest/f'{target}.{new}')
print('Engine rebuild complete. Run bun run build to refresh dist/.')
