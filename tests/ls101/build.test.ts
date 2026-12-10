/**
 * The open LS-101 firmware and engine build here from their sources. The ROM needs only the C preprocessor and the
 * pycparser that `make setup` installs; the engine needs the repository's emsdk clang (tmp/emsdk), so that check runs
 * where it is installed.
 */
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const clang = join(root, 'tmp/emsdk/upstream/bin/clang');
function built(command: string, args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'ls101-build-'));
  try {
    execFileSync(command, [...args, '--output', join(dir, 'out')], { cwd: root, stdio: 'pipe' });
    return readFileSync(join(dir, 'out'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('firmware/ls101.bin is exactly what native/ls101/build_rom.py compiles from controller.c', () => {
  const rom = built(join(root, 'tmp/venv/bin/python'), ['native/ls101/build_rom.py']);
  expect(rom.length).toBe(2048);
  expect(rom.equals(readFileSync(join(root, 'firmware/ls101.bin')))).toBe(true);
});
test.skipIf(!existsSync(clang))('engines/ls101_engine.wasm is exactly what scripts/build-ls101.py links', () => {
  const wasm = built('python3', ['scripts/build-ls101.py']);
  expect(wasm.equals(readFileSync(join(root, 'engines/ls101_engine.wasm')))).toBe(true);
}, 120_000);
