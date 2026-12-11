import { expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const image = join(root, 'firmware/la303.bin');
const wasm = join(root, 'engines/la303_engine.wasm');
// make exports ZIG as mise.toml pins it; the engine bytes are only reproducible with that compiler. Under make a
// missing or different Zig fails the test (make setup installs it); a bare `bun test` without ZIG skips it.
const zig = process.env.ZIG ?? 'zig';
const zigVersion = spawnSync(zig, ['version'], { encoding: 'utf8' }).stdout?.trim();

// The ROM rebuild and the compiler-stream check take ~45 s: they run as their own gate rule (make la303-check).
test('the distributed engine embeds the released program and needs no host imports', () => {
  const binary = readFileSync(image);
  expect(binary.length).toBe(2048);
  expect(createHash('sha1').update(binary).digest('hex')).not.toBe('7a4236b2bc9a5cd4c80c63ca1a193e03becfcb4c');
  const module = readFileSync(wasm);
  expect(module.includes(binary)).toBe(true);
  expect(WebAssembly.Module.imports(new WebAssembly.Module(module))).toEqual([]);
});

test.skipIf(!process.env.ZIG && zigVersion !== '0.14.1')('engines/la303_engine.wasm is exactly what scripts/build-la303.py links with Zig 0.14.1', () => {
  expect(zigVersion).toBe('0.14.1');
  const dir = mkdtempSync(join(tmpdir(), 'la303-engine-'));
  try {
    const output = join(dir, 'engine.wasm');
    execFileSync('python3', ['scripts/build-la303.py', '--zig', zig, '--output', output], {cwd:root, stdio:'pipe'});
    expect(readFileSync(output).equals(readFileSync(wasm))).toBe(true);
  } finally { rmSync(dir, {recursive:true, force:true}); }
}, 180_000);

test('the released ROM repeats every recorded controller comparison on the stock board', () => {
  const dir = mkdtempSync(join(tmpdir(), 'la303-board-'));
  try {
    const report = join(dir, 'controller.json');
    execFileSync('python3', ['tests/la303/reference/controller.py', '--candidate', image, '--report', report], {cwd:root});
    const measured = JSON.parse(readFileSync(report, 'utf8'));
    const released = JSON.parse(readFileSync(join(root, 'evidence/la303-controller.json'), 'utf8'));
    expect(measured.candidateSha256).toBe(released.candidateSha256);
    expect(measured.stimulusSha256).toBe(released.stimulusSha256);
    expect(measured.totals).toEqual(released.totals);
    expect(measured.scenarios).toEqual(released.scenarios);
    expect(measured.highRate).toEqual(released.highRate);
    expect(measured.primaryPins384k).toEqual(released.primaryPins384k);
    expect(measured.internalRam).toEqual(released.internalRam);
    expect(measured.timeWorkflows).toEqual(released.timeWorkflows);
  } finally { rmSync(dir, {recursive:true, force:true}); }
}, 60_000);
