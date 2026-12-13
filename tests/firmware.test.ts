import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { OfflineVaSynth } from '../src/transport/offline.ts';
import { describeFirmware, FREE_JP8000_SHA256, FREE_VIRUS_B_SHA256 } from '../src/device.ts';

// The supported flash images, unpacked by `make firmware` into the gitignored input/. Each control score is
// rendered through the public offline API and compared with the digest the native x86-64 build produced for the
// same score (tests/oracle/*-wasm-controls.json). Without an image its tests are skipped.
const root = new URL('../', import.meta.url);
const oracle = new URL('tests/oracle/', root);
const assetBase = new URL('engines/', root);
const traces = (model: string) => ({ score: model, repeat: model, mute: 'silence', held: `${model}-held`, cutoff: `${model}-cutoff` });

function events(trace: string) {
  return readFileSync(new URL(`${trace}.tsv`, oracle), 'utf8').trim().split('\n').filter(Boolean).map(row => {
    const [frame, ...bytes] = row.trim().split(/\s+/).map(Number);
    return { frame: frame!, bytes: Uint8Array.from(bytes) };
  });
}

async function render(model: 'jp8000' | 'virus-b', mode: 'jit' | 'desktop-jit', firmware: Uint8Array, trace: string, sampleRate: number, frames: number) {
  const synth = await OfflineVaSynth.open({ model, firmware, sampleRate, mode, assetBase, initialEvents: events(trace) });
  const pcm = new Float32Array(frames * 2);
  try {
    // The native receipts were rendered in 128-frame calls; keep the same partition.
    for (let frame = 0; frame < frames; frame += 128) {
      const { left, right } = synth.render(Math.min(128, frames - frame));
      for (let i = 0; i < left.length; i++) { pcm[2 * (frame + i)] = left[i]!; pcm[2 * (frame + i) + 1] = right[i]!; }
    }
    return { sha256: createHash('sha256').update(new Uint8Array(pcm.buffer)).digest('hex'), stats: synth.stats() };
  } finally { synth.close(); }
}

for (const [model, mode, receipt] of [['virus-b', 'jit', 'virus-b'], ['jp8000', 'jit', 'jp8000'], ['jp8000', 'desktop-jit', 'jp8000-desktop']] as const) {
  const rom = new URL(`input/${model}.bin`, root);
  test.skipIf(!existsSync(rom))(`${model} ${mode} renders every control score bit-exactly against the native build`, async () => {
    const firmware = new Uint8Array(readFileSync(rom));
    const controls = JSON.parse(readFileSync(new URL(`${receipt}-wasm-controls.json`, oracle), 'utf8'));
    expect(controls.mode).toBe(mode);
    for (const [control, trace] of Object.entries(traces(model))) {
      const { sha256, stats } = await render(model, mode, firmware, trace, controls.sampleRate, controls.frames);
      expect(`${control} ${sha256}`).toBe(`${control} ${controls.controls[control].nativeSha256}`);
      // The compiled paths must have run, not only the interpreters.
      if (model === 'virus-b') expect(stats.jitRegionInstructions).toBeGreaterThan(0);
      else expect(stats.jitCompiledFrames).toBeGreaterThan(0);
    }
  }, 300_000);
}

// A rebuilt firmware (here the JL8000 image with its last padding byte changed) has no supported hash: it boots
// only with allowUnverifiedFirmware, and then as the model named. A supported revision must still be its own model.
const jpRom = new URL('input/jp8000.bin', root);
test.skipIf(!existsSync(jpRom))('an unverified image boots only on request, and a supported one only as its own model', async () => {
  const original = new Uint8Array(readFileSync(jpRom));
  const rebuilt = original.slice();
  rebuilt[rebuilt.length - 1] = 0;
  const initialEvents = [{ frame: 4410, bytes: new Uint8Array([0x90, 60, 100]) }];
  await expect(OfflineVaSynth.open({ model: 'jp8000', firmware: rebuilt, sampleRate: 44100, assetBase })).rejects.toThrow('Unrecognized firmware');
  await expect(OfflineVaSynth.open({ model: 'virus-b', firmware: original, sampleRate: 44100, assetBase, allowUnverifiedFirmware: true })).rejects.toThrow('different instrument');
  const renders = [];
  for (const firmware of [original, rebuilt]) {
    const synth = await OfflineVaSynth.open({ model: 'jp8000', firmware, sampleRate: 44100, assetBase, initialEvents, allowUnverifiedFirmware: true });
    try { renders.push(synth.render(44100).left); } finally { synth.close(); }
  }
  expect(Math.max(...renders[0]!.map(Math.abs))).toBeGreaterThan(0.01);
  expect(renders[1]).toEqual(renders[0]!);
}, 120000);


// The bundled free/libre firmware (firmware/jp8000-free.bin, built by jl8000-firmware-oss): its hash is a listed
// release, so it boots as the JL8000 like the original vendor image, and a note sounds. With the original vendor image present, both
// open one after the other in one process, as the demo's Firmware select switches them, and each keeps its own sound.
const freeImage = new URL('firmware/jp8000-free.bin', root);
const note = [{ frame: 4410, bytes: new Uint8Array([0x90, 60, 100]) }];
async function noteRender(firmware: Uint8Array) {
  const synth = await OfflineVaSynth.open({ model: 'jp8000', firmware, sampleRate: 44100, assetBase, initialEvents: note });
  try { return synth.render(44100).left; } finally { synth.close(); }
}
test('the bundled free firmware is a listed JL8000 release and sounds', async () => {
  const bytes = new Uint8Array(readFileSync(freeImage));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  expect(sha256).toBe(FREE_JP8000_SHA256);
  // The pages that name the bundled image name this one (firmware/README.md kept an old hash once).
  for (const page of ['README.md', 'firmware/README.md']) expect([page, readFileSync(new URL(page, root), 'utf8').includes(sha256)]).toEqual([page, true]);
  expect(await describeFirmware(bytes)).toEqual({ model: 'jp8000', variant: 'OSS JL8000 free', sha256 });
  const rebuilt = bytes.slice();
  rebuilt[rebuilt.length - 1] ^= 1;
  expect(await describeFirmware(rebuilt)).toEqual({ sha256: createHash('sha256').update(rebuilt).digest('hex') });
  expect(Math.max(...(await noteRender(bytes)).map(Math.abs))).toBeGreaterThan(0.01);
}, 120000);
test.skipIf(!existsSync(new URL('input/jp8000.bin', root)))('the free and the original vendor firmware switch in one process', async () => {
  const free = new Uint8Array(readFileSync(freeImage)), originalVendor = new Uint8Array(readFileSync(new URL('input/jp8000.bin', root)));
  const renders = [];
  for (const firmware of [free, originalVendor, free]) renders.push(await noteRender(firmware));
  for (const render of renders) expect(Math.max(...render.map(Math.abs))).toBeGreaterThan(0.01);
  expect(renders[2]).toEqual(renders[0]!);
  expect(renders[1]).not.toEqual(renders[0]!);
}, 300000);

// The bundled free/libre Virus B firmware (firmware/vaccine-b-free.bin, built by vaccine-b-firmware-oss): a listed
// release, so it boots as the Virus B without allowUnverifiedFirmware, and a note sounds alike in the JIT and the
// interpreter. With the user's original image present, both open one after the other in one process, as the demo's
// Firmware select and the Vaccine B site switch them, and each keeps its own sound.
const freeVirus = new URL('firmware/vaccine-b-free.bin', root);
const virusNote = [{ frame: 22050, bytes: new Uint8Array([0x90, 60, 100]) }];
async function virusRender(firmware: Uint8Array, mode: 'jit' | 'interpreter' = 'jit') {
  const synth = await OfflineVaSynth.open({ model: 'virus-b', firmware, sampleRate: 44100, mode, assetBase, initialEvents: virusNote });
  try { return { left: synth.render(66150).left, stats: synth.stats() }; } finally { synth.close(); }
}
test('the bundled free Virus B firmware is a listed release and sounds alike in the JIT and the interpreter', async () => {
  const bytes = new Uint8Array(readFileSync(freeVirus));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  expect(sha256).toBe(FREE_VIRUS_B_SHA256);
  for (const page of ['README.md', 'firmware/README.md']) expect([page, readFileSync(new URL(page, root), 'utf8').includes(sha256)]).toEqual([page, true]);
  expect(await describeFirmware(bytes)).toEqual({ model: 'virus-b', variant: 'OSS Vaccine B free', sha256 });
  await expect(OfflineVaSynth.open({ model: 'jp8000', firmware: bytes, sampleRate: 44100, assetBase })).rejects.toThrow('different instrument');
  const rebuilt = bytes.slice();
  rebuilt[rebuilt.length - 1] ^= 1;
  expect(await describeFirmware(rebuilt)).toEqual({ sha256: createHash('sha256').update(rebuilt).digest('hex') });
  const jit = await virusRender(bytes), interpreter = await virusRender(bytes, 'interpreter');
  expect(Math.max(...jit.left.map(Math.abs))).toBeGreaterThan(0.01);
  expect([jit.stats.nativeRate, jit.stats.jitRegionInstructions > 0]).toEqual([46875, true]);
  expect(interpreter.left).toEqual(jit.left);
}, 120000);
const virusRom = new URL('input/virus-b.bin', root);
test.skipIf(!existsSync(virusRom))('the free and the original Virus B firmware switch in one process', async () => {
  const free = new Uint8Array(readFileSync(freeVirus)), original = new Uint8Array(readFileSync(virusRom));
  expect((await describeFirmware(original)).variant).toBe('Access Virus B');
  const renders = [];
  for (const firmware of [free, original, free]) renders.push((await virusRender(firmware)).left);
  for (const render of renders) expect(Math.max(...render.map(Math.abs))).toBeGreaterThan(0.01);
  expect(renders[2]).toEqual(renders[0]!);
  expect(renders[1]).not.toEqual(renders[0]!);
}, 300000);
