"""Pack the published library, install it in a fresh consumer and run the actual browser bundles."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--chromium')
args=parser.parse_args()
browser=['--chromium',args.chromium] if args.chromium else []
out=root/'output'
out.mkdir(exist_ok=True)
# VERIFIED: the user's own flash images (`make firmware`); without them the firmware-backed checks report "absent".
firmware={m:root/'input'/f'{m}.bin' for m in ('jp8000','virus-b') if (root/'input'/f'{m}.bin').exists()}
def capture(cmd, cwd=root):
    return subprocess.check_output(cmd,cwd=cwd,text=True)
# VERIFIED: 0.4.0 shipped the dist/ of 0.3.0, because publishing did not build. Packing has to replace an old bundle itself (prepack).
(root/'dist').mkdir(exist_ok=True)
(root/'dist/index.js').write_text('throw new Error("stale dist/: packing did not rebuild it");\n')
with tempfile.TemporaryDirectory() as work:
    folder=Path(work)
    subprocess.run(['bun','pm','pack','--destination',str(folder),'--quiet'],cwd=root,check=True)
    package,=folder.glob('*.tgz')
    subprocess.run(['node','scripts/docs.mjs'],cwd=root,check=True)
    consumer=folder/'consumer'
    consumer.mkdir()
    (consumer/'package.json').write_text('{"name":"consumer","private":true,"type":"module"}')
    subprocess.run(['bun','add','--prefer-offline',str(package)],cwd=consumer,check=True)
    (consumer/'check.mjs').write_text("""
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { VaSynth, OfflineVaSynth, identifyFirmware, ls101Control, LA303_PRESETS, la303Patch, la303Pattern, la303Command, INSTRUMENTS } from 'defuss-va-synth';
const base=new URL('./',import.meta.resolve('defuss-va-synth'));
await assert.rejects(identifyFirmware(new Uint8Array(8)),/512 KiB/);
await assert.rejects(OfflineVaSynth.open({model:'virus-b',firmware:new Uint8Array(524288),sampleRate:48000}),/Unrecognized firmware/);
await assert.rejects(VaSynth.open({context:{},model:'jp8000',firmware:new Uint8Array(0)}),/cross-origin-isolated/);
for (const name of ['osirus','je8086']) {
  const wasmBinary=await readFile(new URL(name+'_engine.wasm',base));
  const module=await (await import(new URL(name+'_engine.mjs',base))).default({wasmBinary});
  const handle=module._gmr_create(name==='je8086'?4:0,48000);
  assert.ok(handle);
  assert.equal(module._gmr_is_valid(handle),0);
  assert.notEqual(module._gmr_load_rom(handle,0,0),0);
  module._gmr_destroy(handle);
}
const ls=await OfflineVaSynth.open({model:'ls101',sampleRate:48000});
ls.schedule([{frame:0,bytes:ls101Control('vcaMode',1)},{frame:47,bytes:Uint8Array.of(0x90,69,100)}]);
const lsAudio=ls.render(4096);
assert.deepEqual(lsAudio.left,lsAudio.right);
assert.ok(lsAudio.left.subarray(0,47).every(x=>x===0));
assert.ok(lsAudio.left.some(x=>Math.abs(x)>0.02));
ls.close();
await assert.rejects(OfflineVaSynth.open({model:'la303',firmware:new Uint8Array(2047),sampleRate:48000}),/2048 bytes/);
const la=await OfflineVaSynth.open({model:'la303',sampleRate:48000});
const preset=LA303_PRESETS[0];
try {
  la.render(4800);
  for (const msg of la303Patch(preset.patch)) la.send(msg);
  la.send(la303Pattern(0,0,0,preset.steps,preset.triplet));
  la.send(la303Command('tempo',preset.bpm));
  la.send(la303Command('run',1));
  const {left,right}=la.render(48000);
  assert.deepEqual(left,right);
  assert.ok(left.every(Number.isFinite) && left.some(v=>Math.abs(v)>0.02));
  assert.ok(la.stats().strobes>=4);
} finally {la.close();}
// The instrument facade from the installed package: the JL8000 and the Vaccine B find their bundled free images next to the bundle.
const sounding={};
for (const model of ['ls101','la303','jp8000','virus-b']) {
  const [left,right]=await INSTRUMENTS[model].render({sampleRate:48000,frames:24000,midi:[{frame:2400,bytes:Uint8Array.of(0x90,57,100)}],events:[{frame:0,param:INSTRUMENTS[model].spec.params[0].name,value:INSTRUMENTS[model].spec.params[0].default}]});
  assert.equal(left.length,24000); assert.equal(right.length,24000);
  let peak=0; for (const v of left.subarray(2400)) peak=Math.max(peak,Math.abs(v));
  assert.ok(peak>0.02,model); sounding[model]=Number(peak.toFixed(3));
}
console.log(JSON.stringify({packagedEngines:4,bothHandlesDestroyed:true,invalidInputsRejected:true,ls101ScheduledFrame:47,la303FactoryPatterns:LA303_PRESETS.length,instrumentPeaks:sounding}));
""")
    (consumer/'check.ts').write_text('''
import { VaSynth, INSTRUMENTS, type Instrument, type InstrumentParam, type LiveInstrument, type LiveOptions, type TimedMidi } from 'defuss-va-synth';
import { OfflineVaSynth } from 'defuss-va-synth/offline';
export async function play(options:LiveOptions, score:TimedMidi[]) {
    const s=await VaSynth.open(options);
    try { await s.scheduleTimed(score); } finally { await s.close(); }
}
export const ls101 = () => OfflineVaSynth.open({model:'ls101',sampleRate:48000});
export const la303 = (firmware?:Uint8Array) => OfflineVaSynth.open({model:'la303',sampleRate:48000,firmware});
export const offline = OfflineVaSynth.open;
export const knobs = (i: Instrument): readonly InstrumentParam[] => i.spec.params;
export async function producer(context: AudioContext): Promise<LiveInstrument> {
    const live = await INSTRUMENTS.la303.live(context, { params: { cutoff: 40 }, overlap: 'slide' });
    live.receive(Uint8Array.of(0x90, 45, 100), performance.now() + 10);
    live.set('resonance', 90);
    return live;
}
''')
    subprocess.run(['node',root/'node_modules/typescript/bin/tsc','--strict','--noEmit',
                    '--module','NodeNext','--target','ES2022','check.ts'],cwd=consumer,check=True)
    text=capture(['node','check.mjs'],consumer)
    package_result=json.loads(text.strip().splitlines()[-1])
    # VERIFIED: the live facade of the installed package, in Chromium; its summary lands in output/e2e/instrument-live.json.
    instruments=json.loads(capture(['python3','tests/instrument/browser_check.py',str(out/'e2e'),'--package',str(consumer/'node_modules/defuss-va-synth'),*browser]).strip().splitlines()[-1])
    for name in ('yin.mjs','pitch.mjs'):
        shutil.copy(root/'tests/e2e'/name,consumer/name)
    pitch=json.loads(capture(['node','pitch.mjs',*[f'{m}={p}' for m,p in firmware.items()]],consumer).strip().splitlines()[-1]) if firmware else {'firmware':'absent'}
live=[a for m,p in firmware.items() for a in ('--firmware',str(p),'--expect',f"{m}={pitch['live'][m]['f0']},{pitch['live'][m]['rmsDbfs']}")]
demo=json.loads(capture(['python3','demo/browser_check.py',*browser,*live]).strip().splitlines()[-1])
ring=json.loads(capture(['python3','tests/transport/browser_check.py','--worklet',str(root/'dist/worklet.js'),*browser]))
# The JL8000 site (docs/jl8000): every route and the panel on the running firmware; an original vendor image, if present, as the user's own.
# VERIFIED: its summary lands in output/e2e/jp8000-site.json and in consumer.json under 'site'.
site=json.loads(capture(['python3','docs/jl8000/browser_check.py',str(out/'e2e'),*browser,*(['--firmware',str(firmware['jp8000'])] if 'jp8000' in firmware else [])]).strip().splitlines()[-1])
# The Vaccine B site (docs/vaccine_b): every route and the panel; with the user's own image, the panel on the running firmware.
# VERIFIED: its summary lands in output/e2e/vaccine-b-site.json and in consumer.json under 'vaccineB'.
vaccine=json.loads(capture(['python3','docs/vaccine_b/browser_check.py',str(out/'e2e'),*browser,*(['--firmware',str(firmware['virus-b'])] if 'virus-b' in firmware else [])]).strip().splitlines()[-1])
ls101=json.loads(capture(['python3','docs/ls101/browser_check.py',str(out/'e2e'),*browser]).strip().splitlines()[-1])
la303_image=os.environ.get('LA303_ORIGINAL_ROM')
if la303_image and Path(la303_image).stat().st_size!=2048:
    raise SystemExit('LA303_ORIGINAL_ROM must be the raw 2,048-byte controller image, not an archive')
la303=json.loads(capture(['python3','docs/la303/browser_check.py',str(out/'e2e'),*browser,
                          *(['--firmware',la303_image] if la303_image else [])]).strip().splitlines()[-1])
(out/'consumer.json').write_text(json.dumps({'package':package_result,'pitch':pitch,'demo':demo,'transport':ring,'site':site,'vaccineB':vaccine,'ls101':ls101,'la303':la303,'instruments':instruments},indent=2)+'\n')
print(out/'consumer.json')
