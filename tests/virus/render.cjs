// Exercise the complete firmware device through its public C ABI. PCM is private.
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');

async function main() {
  const [loader, wasm, image, mode='jit', framesArg='65536', output, tracePath, reference] = process.argv.slice(2);
  assert.ok(['jit','interpreter'].includes(mode), 'Expected jit or interpreter');
  const frames = Number(framesArg);
  assert.ok(Number.isSafeInteger(frames) && frames > 0);
  const trace = tracePath
    ? fs.readFileSync(tracePath,'utf8').trim().split(/\n/).filter(Boolean).map(line=>line.trim().split(/\s+/).map(Number))
    : [[4096,0x90,60,100],[32768,0x80,60,0]].filter(event=>event[0]<frames);
  let previous = -1;
  for (const [at,status,a,b] of trace) {
    assert.ok(Number.isSafeInteger(at) && at>previous && at<frames);
    assert.ok(status>=128 && status<=239 && [a,b].every(n=>Number.isInteger(n) && n>=0 && n<=127));
    previous=at;
  }
  const {default:factory} = await import(pathToFileURL(path.resolve(loader)));
  const binary = fs.readFileSync(wasm);
  const api = await factory({wasmBinary:binary, print(){}, printErr:console.error});
  api._va_virus_jit_mode(mode==='jit'?1:0);
  const handle = api._gmr_create(0,46875);
  const rom = fs.readFileSync(image);
  assert.equal(rom.length,524288,'512 KiB Virus B flash');
  const romPtr = api._malloc(rom.length);
  api.HEAPU8.set(rom,romPtr);
  const start = performance.now();
  assert.equal(api._gmr_load_rom(handle,romPtr,rom.length),0,'firmware boot');
  api._free(romPtr);
  const loadMs = performance.now()-start;
  const outputPtr = api._malloc(128*2*4);
  const message = api._malloc(3);
  const samples = Buffer.alloc(frames*8);
  let peak=0, energy=0, firstSignal=-1, cursor=0;
  const runStart = performance.now();
  for (let frame=0; frame<frames;) {
    const event = trace[cursor]?.[0]===frame ? trace[cursor++].slice(1) : null;
    const count = Math.min(128, frames-frame, (trace[cursor]?.[0] ?? frames)-frame);
    if (event) api.HEAPU8.set(event,message);
    assert.equal(api._gmr_process(handle,0,outputPtr,count,message,event?3:0,0,0,0),0,'gmr_process');
    const floats = new Float32Array(api.HEAPU8.buffer,outputPtr,count*2);
    for (let i=0; i<floats.length; ++i) {
      const value = floats[i];
      assert.ok(Number.isFinite(value));
      peak = Math.max(peak,Math.abs(value));
      energy += value*value;
      if (firstSignal===-1 && Math.abs(value)>0.00001) firstSignal=frame+(i>>1);
    }
    Buffer.from(floats.buffer, floats.byteOffset,count*8).copy(samples,frame*8);
    frame+=count;
  }
  const renderMs = performance.now()-runStart;
  const counts = Array.from({length:7},(_,i)=>api._va_virus_jit_stat(i));
  api._free(outputPtr);
  api._free(message);
  api._gmr_destroy(handle);
  assert.ok(peak>0.00001,'non-silent output');
  if (mode==='jit') assert.ok(counts[0]>0 && counts[1]>0);
  if (output && output!=='-') fs.writeFileSync(output,samples);
  if (reference) assert.ok(samples.equals(fs.readFileSync(reference)),'native PCM differs');
  const hash = data=>createHash('sha256').update(data).digest('hex');
  console.log(JSON.stringify({mode,frames,loadMs,renderMs,realtime:frames/46875*1000/renderMs,
    peak,rms:Math.sqrt(energy/(2*frames)),firstSignal,counts,firmwareSha256:hash(rom),
    wasmSha256:hash(binary),pcmSha256:hash(samples),nativeExact:reference?true:undefined}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
