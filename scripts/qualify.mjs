/**
 * Compare a firmware-backed render with private native stereo reference PCM. A prior receipt (.json) in place of the
 * PCM supplies the digest the native executable produced; only byte-identical output qualifies against it.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { OfflineVaSynth } from '../dist/firmware-host.js';
const [model, romPath, nativePath, mode='jit', jsonPath, pcmPath]=process.argv.slice(2);
if (!['jp8000','virus-b'].includes(model)||!romPath||!nativePath||!jsonPath) throw Error('Usage: qualify.mjs jp8000|virus-b ROM REFERENCE.f32|RECEIPT.json jit|desktop-jit|interpreter REPORT.json [PRIVATE.f32]');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const rate=model==='jp8000'?88200:46875;
const trace=await readFile(new URL(`../tests/oracle/${model}.tsv`,import.meta.url),'utf8');
const events=trace.trim().split('\n').map(line=>{const [frame,...data]=line.trim().split(/\s+/).map(Number);return {frame,bytes:Uint8Array.from(data)};});
const rom=await readFile(romPath), frames=model==="jp8000"?573300:304688;
const receipt=nativePath.endsWith('.json')?JSON.parse(await readFile(nativePath,'utf8')):null;
if(receipt) assert.ok(receipt.model===model && receipt.frames===frames && /^[0-9a-f]{64}$/.test(receipt.nativeSha256),'Receipt is for another model or score');
const refBytes=receipt?null:await readFile(nativePath);
if(refBytes) assert.equal(refBytes.length, frames*8, "Unexpected native reference length");
const ref=refBytes?new Float32Array(refBytes.buffer,refBytes.byteOffset,refBytes.byteLength/4):null;
const pcm=new Float32Array(frames*2);
const t0=performance.now();
const synth=await OfflineVaSynth.open({model,firmware:rom,sampleRate:rate,mode,initialEvents:events});
const t1=performance.now();
let stats;
try {
  for(let offset=0;offset<frames;offset+=128){
    const {left,right}=synth.render(Math.min(128,frames-offset));
    for(let i=0;i<left.length;i++){pcm[(offset+i)*2]=left[i];pcm[(offset+i)*2+1]=right[i];}
  }
  stats=synth.stats();
} finally { synth.close(); }
const dt=performance.now()-t1;
const renderedSha256=sha(new Uint8Array(pcm.buffer)), nativeSha256=receipt?receipt.nativeSha256:sha(refBytes);
let maxAbsError=0,sse=0,power=0,peak=0,firstDifferentFrame=-1;
for(let i=0;i<pcm.length;i++){
  assert.ok(Number.isFinite(pcm[i]));peak=Math.max(peak,Math.abs(pcm[i]));
  if(!ref) continue;
  const err=pcm[i]-ref[i];
  if(err!==0&&firstDifferentFrame<0) firstDifferentFrame=Math.floor(i/2);
  maxAbsError=Math.max(maxAbsError,Math.abs(err));sse+=err*err;power+=ref[i]**2;
}
// Against a digest only identical bytes are measurable: equal digests mean zero error at every sample.
if(!ref && renderedSha256!==nativeSha256){maxAbsError=null;sse=null;firstDifferentFrame=null;}
const report={model,mode,node:process.version,firmwareSha256:sha(rom),traceSha256:sha(trace),hostSha256:sha(await readFile(new URL('../dist/firmware-host.js',import.meta.url))),factorySha256:sha(await readFile(new URL(`../dist/${model==='jp8000'?'je8086':'osirus'}_engine.mjs`,import.meta.url))),wasmSha256:sha(await readFile(new URL(`../dist/${model==='jp8000'?'je8086':'osirus'}_engine.wasm`,import.meta.url))),nativeSha256,renderedSha256,nativeSource:receipt?'receipt digest':'pcm',rate,frames,peak,firstDifferentFrame,maxAbsError,rmsError:sse===null?null:Math.sqrt(sse/pcm.length),snrDb:sse===null?null:sse?10*Math.log10(power/sse):'infinite',bitExact:renderedSha256===nativeSha256,nativeToleranceMet:maxAbsError!==null&&maxAbsError<=1e-5,bootMs:t1-t0,renderMs:dt,realtimeMultiple:(1000*frames/rate)/dt,stats};
if(pcmPath)await writeFile(pcmPath,new Uint8Array(pcm.buffer));
await writeFile(jsonPath,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
assert.ok(peak>0.005,'No musical output');
if(mode!=='interpreter')assert.ok(stats.jitCompiledFrames>0||stats.jitCompiledInstructions>0,'No compiled guest code executed');
if (!report.nativeToleranceMet) process.exitCode=2;
