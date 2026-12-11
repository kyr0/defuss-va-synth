import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { openLa303Device } from '../../src/la303/device.ts';
import { LA303_PRESETS, OfflineVaSynth, la303Command, la303Memory, la303Midi, la303Patch, la303Pattern, decodeLa303Memory, decodeLa303Status } from '../../src/index.ts';

const assets=new URL('../../engines/',import.meta.url);
const image=()=>new Uint8Array(readFileSync(new URL('../../firmware/la303.bin',import.meta.url)));
const open=(firmware?:Uint8Array)=>OfflineVaSynth.open({model:'la303',sampleRate:48000,assetBase:assets,firmware});
test('the public factory schedules an isolated real circuit and accepts the free 2048-byte replacement',async()=>{
  const [built, supplied]=await Promise.all([open(),open(image())]);
  try {
    for(const synth of [built,supplied]) {
      synth.schedule([{frame:287,bytes:Uint8Array.of(0x90,48,110)},{frame:4000,bytes:Uint8Array.of(0x80,48,0)}]);
    }
    const a=built.render(6000),b=supplied.render(6000);
    expect(a.left).toEqual(a.right);
    // Audible onset through the circuit and repeatable rendering with either ROM loading path.
    expect(a.left.some(x=>Math.abs(x)>0.01)).toBe(true);
    expect(a.left).toEqual(b.left);
    expect(a.left.every(Number.isFinite)).toBe(true);
  } finally {built.close();supplied.close();}
});
test('invalid images and render ranges reject before disturbing audio',async()=>{
  await expect(open(new Uint8Array(2047))).rejects.toThrow(/2048/);
  await expect(openLa303Device(7999,assets)).rejects.toThrow(/rate/);
  const c=await openLa303Device(44100,assets);
  try {
    expect(()=>c.render(new Float32Array(2),new Float32Array(2),1,2)).toThrow();
    const out=new Float32Array(3);out[0]=42;out[2]=91;
    c.render(out,out,1,1);
    expect([out[0],out[2]]).toEqual([42,91]);
  } finally {c.close();}
  expect(()=>c.stats()).toThrow(/closed/);
});
test('write and read physical nibbles atomically; malformed packets leave the running machine usable',async()=>{
  const synth=await open();
  function snapshot(){synth.send(la303Command('readMemory'));synth.render(1);return decodeLa303Memory(synth.takeMidiOut())!;}
  try {
    synth.render(4800);
    const ram=snapshot();ram[63]=5;synth.send(la303Memory(ram));
    synth.send(la303Pattern(2,1,4,[{key:7,accent:true},{key:0,time:'rest'}]));
    const edited=snapshot(),base=0x400+2*0x200+0x100+4*16;
    expect(edited[63]).toBe(5);
    expect(edited.subarray(base,base+3)).toEqual(Uint8Array.of(7,15,14));
    expect(edited[base+128]).toBe(4);
    const bad=la303Pattern(0,0,0,[{key:4}]);bad[9]=20;synth.send(bad);
    expect(snapshot()).toEqual(edited);
    synth.send(la303Command('track',6));synth.send(la303Command('mode',0));synth.send(la303Command('status'));synth.render(1);
    const state=decodeLa303Status(synth.takeMidiOut());expect(state?.mode).toBe(0);expect(state?.track).toBe(6);
    synth.send(la303Command('panic'));synth.render(256);
    expect(synth.stats().running).toBe(0);
  } finally {synth.close();}
});
test('external MIDI clock drives the sequencer; other system bytes and foreign channels are dropped',async()=>{
  const preset=LA303_PRESETS[0]!;
  const [clocked,idle]=await Promise.all([open(),open()]);
  try {
    for(const synth of [clocked,idle]) {
      synth.render(4800);
      for(const control of la303Patch(preset.patch)) synth.send(control);
      synth.send(la303Pattern(0,0,0,preset.steps,preset.triplet));
      synth.send(la303Command('sync',1));
      synth.send(la303Midi([0xfa])!);
    }
    // 24 clocks per quarter at 120 BPM: one F8 every 1000 frames, two beats.
    for(let tick=0;tick<48;tick++) {clocked.send(la303Midi([0xf8])!);clocked.render(1000);idle.render(1000);}
    expect(clocked.stats().strobes).toBeGreaterThanOrEqual(4);
    expect(idle.stats().strobes).toBe(0);
    clocked.send(la303Midi([0xfc])!);clocked.render(256);
    expect(clocked.stats().running).toBe(0);
  } finally {clocked.close();idle.close();}
  expect([la303Midi([0xfe]),la303Midi([0xf2,1,2]),la303Midi([0x91,60,100],1),la303Midi([0xe0,0,64])]).toEqual([null,null,null,null]);
  expect(la303Midi([0x90,60,100],1)).toEqual(Uint8Array.of(0x90,60,100));
});
