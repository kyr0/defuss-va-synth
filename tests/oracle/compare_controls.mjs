/** Compare every native control render to the public Wasm offline renderer. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [model, romPath, nativeDir, output, entryPath, mode='jit'] = process.argv.slice(2);
const models = { jp8000: [88200, 573300], "virus-b": [46875, 304688] };
if (!(model in models) || !romPath || !nativeDir || !output)
    throw Error("Usage: node compare_controls.mjs jp8000|virus-b ROM NATIVE_DIR|NATIVE_RECEIPT.json REPORT.json [dist/firmware-host.js] [jit|desktop-jit]");

const recorded = nativeDir?.endsWith(".json") ? JSON.parse(await readFile(nativeDir, "utf8")) : null;
if (recorded && (recorded.model !== model || recorded.mode !== mode)) throw Error("Native digest receipt is for another model or mode");
const entry = entryPath ? pathToFileURL(resolve(entryPath)) : new URL("../../dist/firmware-host.js", import.meta.url);
const { OfflineVaSynth } = await import(entry);
const hash = data => createHash("sha256").update(data).digest("hex");
const firmware = await readFile(romPath);
const [sampleRate, frames] = models[model];
const report = { model, sampleRate, frames, mode, firmwareSha256: hash(firmware), node: process.version,
    javascriptSha256: hash(await readFile(entry)), controls: {} };
const prefix = model === "jp8000" ? "je8086" : "osirus";
report.wasmSha256 = hash(await readFile(new URL(prefix + "_engine.wasm", entry)));
report.factorySha256 = hash(await readFile(new URL(prefix + "_engine.mjs", entry)));

for (const [control, trace] of Object.entries({
    score: model, repeat: model, mute: "silence", held: model + "-held", cutoff: model + "-cutoff",
})) {
    const score = await readFile(new URL(trace + ".tsv", import.meta.url), "utf8");
    const initialEvents = score.trim().split("\n").filter(Boolean).map(row => {
        const [frame, ...bytes] = row.split(/\s+/).map(Number);
        return { frame, bytes: Uint8Array.from(bytes) };
    });
    // A directory holds the native PCM; a JSON receipt holds the digests the native executable produced.
    const native = recorded ? null : await readFile(resolve(nativeDir, control + ".f32le"));
    if (native) assert.equal(native.length, frames * 8);
    const synth = await OfflineVaSynth.open({ model, firmware, sampleRate, mode, initialEvents });
    const pcm = new Float32Array(frames * 2);
    let stats;
    try {
        for (let frame = 0; frame < frames; frame += 128) {
            const count = Math.min(128, frames - frame);
            const {left, right} = synth.render(count);
            for (let i = 0; i < count; ++i) {
                pcm[2 * (frame + i)] = left[i];
                pcm[2 * (frame + i) + 1] = right[i];
            }
        }
        stats = synth.stats();
    } finally {
        synth.close();
    }
    const wasmSha256 = hash(new Uint8Array(pcm.buffer));
    const nativeSha256 = native ? hash(native) : recorded.controls[control].nativeSha256;
    const compiled = stats.jitCompiledFrames > 0 || stats.jitCompiledInstructions > 0;
    report.controls[control] = { scoreSha256: hash(score), wasmSha256, nativeSha256, compiled,
        byteExact: nativeSha256 === wasmSha256 };
}
await writeFile(output, JSON.stringify(report, null, 2) + "\n");
assert.ok(Object.values(report.controls).every(control => control.compiled && control.byteExact),
    "See report for mismatching controls or an inactive JIT");
