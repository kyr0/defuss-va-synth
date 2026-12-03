import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createEspJit } from '../../src/jit/esp.ts';

// Measures the production device at board rate; the actual worklet has a separate browser test.
const [enginePath, romPath, tracePath, seconds='6.5', block='235', mode='jit', repeat='0', oraclePath] = process.argv.slice(2);
assert.ok(enginePath && romPath && tracePath, 'Usage: firmware.mjs engine.mjs firmware.bin trace.tsv [seconds] [nativeBlockFrames] [jit|interpreter|desktop-jit] [traceRepeatSeconds] [nativeStereoF32LE]');
const blockSize=Number(block), duration=Number(seconds);
assert.ok(Number.isInteger(blockSize) && blockSize>0 && blockSize<=2048 && duration>0);
assert.ok(['jit','interpreter','desktop-jit'].includes(mode));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const engine=pathToFileURL(resolve(enginePath));
const binary=readFileSync(new URL(engine.href.replace(/\.mjs$/,'.wasm')));
const trace=readFileSync(tracePath,'utf8');
const events=trace.trim().split(/\r?\n/).filter(Boolean).map(line=>line.trim().split(/\s+/).map(Number));
const rom=readFileSync(romPath);
const jit=createEspJit(mode==='desktop-jit'?'desktop':'cycle'), links=[];
const options={...jit.options};
const compile=options.defussEspCompile;
let frame=0;
options.defussEspCompile=(memory,desc,tick)=>{
  const t=performance.now();
  const result=compile(memory,desc,tick);
  links.push({frame,ms:performance.now()-t});
  return result;
};
const {default:factory}=await import(engine.href);
const api=await factory({wasmBinary:binary,print(){},printErr(){},...(mode==='interpreter'?{}:options)});
const handle=api._gmr_create(4,88200), romAt=api._malloc(rom.length);
api.HEAPU8.set(rom,romAt);
const boot=performance.now();
assert.equal(api._gmr_load_rom(handle,romAt,rom.length),0);
const bootMs=performance.now()-boot,nativeRate=api._gmr_get_samplerate(handle);
api._free(romAt);
const samples=Math.floor(nativeRate*duration), period=Math.round(Number(repeat)*nativeRate);
if(period){
  assert.ok(period>0 && events.every(event=>event[0]>=0 && event[0]<period));
  const phrase=events.slice();
  for(let base=period;base<samples;base+=period)for(const e of phrase)events.push([base+e[0],...e.slice(1)]);
}
const oracle=oraclePath?readFileSync(oraclePath):null;
if(oracle)assert.equal(oracle.byteLength,samples*8,'Oracle duration or channel count mismatch');
const output=api._malloc(blockSize*2*4), midi=api._malloc(64);
const recorded=createHash('sha256'), blocks=[];
let next=0,peak=0;
try {
  while(frame<samples){
    let size=0;
    while(next<events.length && events[next][0]===frame) {
      const bytes=events[next++].slice(1);
      assert.ok(size+bytes.length<=64);
      api.HEAPU8.set(bytes,midi+size);size+=bytes.length;
    }
    const count=Math.min(blockSize,samples-frame,(events[next]?.[0]??Infinity)-frame);
    assert.ok(count>0,'Expected sorted MIDI trace with integer, nonnegative frame offsets');
    const t=performance.now();
    const result=api._gmr_process(handle,0,output,count,midi,size,0,0,0);
    const ms=performance.now()-t;
    assert.equal(result,0);
    blocks.push({frame,count,ms});
    const pcm=api.HEAPF32.subarray(output/4,output/4+count*2);
    const bytes=new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength);
    recorded.update(bytes);
    if(oracle)assert.equal(Buffer.compare(bytes,oracle.subarray(frame*8,(frame+count)*8)),0,`PCM differs in native block beginning at frame ${frame}`);
    for(const s of pcm){assert.ok(Number.isFinite(s));peak=Math.max(peak,Math.abs(s));}
    frame+=count;
  }
  function quantiles(items){
    const times=items.map(x=>x.ms).sort((a,b)=>a-b);
    const at=q=>times[Math.max(0,Math.ceil(q*times.length)-1)]??0;
    return {count:times.length,p50Ms:at(.5),p99Ms:at(.99),p999Ms:at(.999),maxMs:at(1)};
  }
  function stats(series) {
    let ms=0,frames=0,debt=0,worstDebt=0,overBudget=0;
    for(const b of series){
      ms+=b.ms;frames+=b.count;
      const excess=b.ms-1000*b.count/nativeRate;
      if(excess>0)overBudget++;
      debt=Math.max(0,debt+excess);
      worstDebt=Math.max(worstDebt,debt);
    }
    return {...quantiles(series),overBudget,ms,frames,speed:frames*1000/(nativeRate*ms),maxContiguousExcessMs:worstDebt};
  }
  const warm=blocks.filter(b=>b.frame>=3*nativeRate);
  const firstSeconds=Array.from({length:Math.min(Math.ceil(duration),8)},(_,i)=>stats(blocks.filter(b=>b.frame>=i*nativeRate && b.frame<(i+1)*nativeRate)));
  console.log(JSON.stringify({node:process.version,mode,nativeRate,blockSize,duration,repeatSeconds:Number(repeat),bootMs,firmwareSha256:digest(rom),engineSha256:digest(binary),
    traceSha256:digest(trace),oracleSha256:oracle?digest(oracle):null,byteExact:oracle?true:null,pcmSha256:recorded.digest('hex'),peak,all:stats(blocks),afterThreeSeconds:stats(warm),firstSeconds,
    relinks:quantiles(links),jit:jit.stats},null,2));
} finally {api._free(output);api._free(midi);api._gmr_destroy(handle);}
