// Exercise the application-facing Device, panel protocol and shipped factory patterns.
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const [cmd, catalogPath, wasmPath, scoreFile, destination, optionalRom] = process.argv.slice(2);
const moduleUrl = (name) => pathToFileURL(resolve(catalogPath, name)).href;
const { LA303_PRESETS } = await import(moduleUrl('presets.ts'));
if (cmd === 'catalog') {
  process.stdout.write(JSON.stringify(LA303_PRESETS));
} else if (cmd === 'play') {
  if (basename(wasmPath) !== 'la303_engine.wasm') throw Error('Expected shipped WASM filename');
  const { openLa303Device } = await import(moduleUrl('device.ts'));
  const { la303Pattern, la303Patch, la303Command } = await import(moduleUrl('protocol.ts'));
  const assets = pathToFileURL(resolve(dirname(wasmPath)) + sep);
  const optionalImage = optionalRom ? await readFile(optionalRom) : undefined;
  for (const score of JSON.parse(await readFile(scoreFile, 'utf8'))) {
    const { id, index, pre, playing, tail, rate } = score;
    const preset = LA303_PRESETS[index];
    const device = await openLa303Device(rate, assets, optionalImage);
    for (const event of la303Patch(preset.patch)) device.midi(event);
    device.midi(la303Pattern(0, 0, 0, preset.steps, preset.triplet));
    device.midi(la303Command('tempo', preset.bpm));
    const pcm = new Float32Array(pre + playing + tail);
    const frame = new Float32Array(1);
    const bus = { strobe: [], gate: [], slide: [] };
    let before = device.stats();
    for (let i = 0; i < pcm.length; ++i) {
      if (i === pre) device.midi(la303Command('run', 1));
      if (i === pre + playing) device.midi(la303Command('run', 0));
      device.render(frame, frame, 0, 1);
      pcm[i] = frame[0];
      const now = device.stats();
      if (now.strobes !== before.strobes) bus.strobe.push([i + 1, now.dac, now.boardAccent]);
      if (now.boardGate !== before.boardGate) bus.gate.push([i + 1, now.boardGate]);
      if (now.boardSlide !== before.boardSlide) bus.slide.push([i + 1, now.boardSlide]);
      before = now;
    }
    await writeFile(join(destination, id + '.f32'), new Uint8Array(pcm.buffer));
    await writeFile(join(destination, id + '.json'), JSON.stringify(bus));
    device.close();
  }
} else throw Error('Unknown factory benchmark operation');
