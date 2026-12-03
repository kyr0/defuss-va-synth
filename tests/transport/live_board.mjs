// Run by live_board.py on an isolated loopback origin with one user-provided firmware file.
import { VaSynth } from '/dist/index.js';

function reference(options) {
  const worker = new Worker('/oracle.js', {type:'module'});
  return new Promise((resolve,reject) => {
    const timer=setTimeout(()=>{ worker.terminate();reject(new Error('Offline comparison timed out')); },180000);
    function done(){clearTimeout(timer);worker.terminate();}
    worker.onmessage=({data})=>{done(); if(data.error) reject(new Error(data.error));else resolve(data);};
    worker.onerror=e=>{done();reject(new Error(e.message));}; worker.postMessage(options);
  });
}
function diff(a,b,start,end){
  let peak=0;
  for(let i=start;i<end;i++) peak=Math.max(peak,Math.abs(a.left[i]-b.left[i]),Math.abs(a.right[i]-b.right[i]));
  return peak;
}
export async function run({model,rate,seconds,lead,preroll,qualifyOnly}) {
  const firmware=new Uint8Array(await (await fetch('/fixture')).arrayBuffer());
  const ctx=new AudioContext({sampleRate:rate,latencyHint:'interactive'});
  // Advance a nonzero AudioContext epoch before opening the synth, then hold it stable through arming.
  await ctx.resume(); await new Promise(resolve=>setTimeout(resolve,125)); await ctx.suspend();
  // Offline comparison is bounded even when the realtime qualification is extended to minutes.
  const captureFrames=Math.ceil(Math.min(seconds,9)*rate/128)*128;
  const wallFrames=Math.ceil(seconds*rate/128)*128;
  const storage=new SharedArrayBuffer(captureFrames*2*4);
  const target=new Float32Array(storage);
  const bootStarted=performance.now();
  let live, node, telemetry;
  const base=new URL('/dist/',location.href);
  const setup={context:ctx,model,firmware,assetBase:base,mode:'jit',latencyFrames:lead};
  if(preroll!==null) setup.prerollFrames=preroll;
  let events, firstOff, secondOn, gainAt, sustainedEvents=0;
  let armed,bootMs,elapsed,overflowRejected,final,finalError,closedReject,meter=[];
  try {
    live=await VaSynth.open(setup);
    bootMs=performance.now()-bootStarted;
    await ctx.audioWorklet.addModule('/capture.js');
    node=new AudioWorkletNode(ctx,'va-qualified-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',processorOptions:{storage,captureFrames,wallFrames}});
    live.output.connect(node).connect(ctx.destination);
    armed=live.stats();
    if(armed.frame!==lead || armed.outputFrames!==0) throw new Error('Unstable frame zero: '+JSON.stringify(armed));
    // Record a pre-start immediate CC at the exact first unrendered frame; ensure a cleared note cannot leak.
    await live.schedule([{frame:lead+1,bytes:Uint8Array.of(0x90,95,124)}]);
    await live.clear();
    await live.send(Uint8Array.of(0xb0,1,0));
    const early=armed.prerollFrames>=rate ? .5 : 3;
    const firstOn=Math.floor(rate*early)+1;
    firstOff=firstOn+Math.floor(rate*.75)+1;
    secondOn=firstOff+Math.floor(rate*.75)+3;
    const secondOff=secondOn+Math.floor(rate*.75)+1;
    gainAt=firstOn-1;
    const copy=(frame,bytes)=>({frame,bytes:Uint8Array.from(bytes)});
    const music=[copy(secondOff,[0x80,69,0]),copy(secondOn,[0x90,69,100]),copy(firstOff,[0x80,57,0]),copy(gainAt,[0xb0,7,100]),copy(firstOn,[0x90,57,100])];
    // A long qualification exercises changing polyphony throughout the wall interval.
    if (qualifyOnly) {
      const chords=[[48,55,60,64],[50,57,62,65],[43,55,59,62],[45,52,57,60]];
      const steps=Math.min(900,Math.max(0,Math.floor((wallFrames-secondOff)/rate)-1));
      const spacing=Math.max(rate,Math.floor((wallFrames-secondOff)/(steps+1)));
      for(let i=0;i<steps;i++) {
        const at=secondOff+(i+1)*spacing;
        for(const key of chords[i%chords.length]) {
          music.push(copy(at,[0x90,key,70+i%40]),copy(at+Math.floor(rate*.7),[0x80,key,0]));
          sustainedEvents+=2;
        }
      }
    }
    const queuedBeforeReject=live.stats().queuedEvents;
    try { await live.schedule([copy(firstOn,[0x90,67,100]),copy(firstOn,[0x90,99])]);overflowRejected=false; }
    catch { overflowRejected=live.stats().queuedEvents===queuedBeforeReject; }
    // Interleave equal-priority, explicitly framed and context-seconds events. The offline oracle
    // receives the independently specified target frame for every message.
    const epoch=ctx.currentTime;
    await live.schedule(music.filter((_,i)=>!(i%2)));
    await live.scheduleTimed(music.filter((_,i)=>i%2).map(e=>({time:epoch + e.frame/rate,bytes:e.bytes})));
    events=[copy(lead,[0xb0,1,0]),...music];
    const completed=new Promise((resolve,reject)=>{
      const stop=setTimeout(()=>reject(new Error('Audio clock failed to advance')),seconds*2000+30000);
      node.port.onmessage=e=>{clearTimeout(stop);resolve(e.data);};
      node.onprocessorerror=()=>{clearTimeout(stop);reject(new Error('Capture processor error'));};
    });
    telemetry=setInterval(()=>{let s=live.stats();meter.push({ms:Math.round(performance.now()-bootStarted),frame:s.frame,depth:s.bufferedFrames,underruns:s.underruns});},1000);
    performance.mark('va-replay-begin');
    const start=performance.now(); await ctx.resume(); await completed; await ctx.suspend();
    performance.mark('va-replay-end');
    elapsed=performance.now()-start;
    final=live.stats();finalError=live.failure?.message ?? null;
    await live.close();
    try { await live.send(Uint8Array.of(0x80,57,0));closedReject=false; } catch {closedReject=true;}
  } finally { clearInterval(telemetry); await live?.close(); node?.disconnect(); await ctx.close(); }
  const report={model,rate,seconds,leadFrames:lead,sustainedEvents,bootMs,wallElapsedMs:elapsed,armed,final,invalidBatchRejected:overflowRejected,afterCloseRejected:closedReject,workerFailure:finalError,meter};
  if(qualifyOnly) return report;
  const opts={model,rate,firmware,base:base.href,events,prerollFrames:armed.prerollFrames};
  const nominal=await reference({...opts,frames:captureFrames});
  const pattern=[1,17,63,64,127,128,255,509,3,1024,111];
  const jitter=await reference({...opts,frames:secondOn,pattern});
  const leftBits=new Uint32Array(nominal.left.buffer),rightBits=new Uint32Array(nominal.right.buffer);
  const jitterLeftBits=new Uint32Array(jitter.left.buffer),jitterRightBits=new Uint32Array(jitter.right.buffer);
  const targetBits=new Uint32Array(storage);
  let firstPartitionDifference=-1;
  for(let i=0;i<secondOn;i++) if(leftBits[i]!==jitterLeftBits[i] || rightBits[i]!==jitterRightBits[i]) { firstPartitionDifference=i; break; }
  report.partition={frames:secondOn,pattern,firstDifference:firstPartitionDifference,peakDifference:diff(nominal,jitter,0,secondOn)};
  const held=await reference({...opts,events:events.filter(e=>e.frame!==firstOff),frames:secondOn});
  // An underrun adds stereo zero frames and leaves the next device sample pending. Match each emitted
  // device frame in order; an unmatching nonzero pair is always a failure. No gain, time stretch or lag fitting.
  let consumed=0, insertedZeros=0, firstDifference=-1, livePeak=0, signalFrames=0;
  for(let i=0;i<captureFrames;i++) {
    const l=target[i*2],r=target[i*2+1];
    livePeak=Math.max(livePeak,Math.abs(l),Math.abs(r));
    if(l!==0||r!==0) signalFrames++;
    if(firstDifference>=0)continue;
    if(targetBits[2*i]===leftBits[consumed] && targetBits[2*i+1]===rightBits[consumed]) consumed++;
    else if(l===0 && r===0) insertedZeros++;
    else firstDifference=i;
  }
  report.pcm={captureFrames,consumed,insertedZeros,firstDifference,livePeak,signalFrames,
    matchedThroughFirstRelease:consumed>firstOff,firstOff,secondOn,
    identicalUntilFirstOff:diff(nominal,held,0,firstOff)===0,heldVsReleasedPeakDifference:diff(nominal,held,firstOff,secondOn),referenceStats:nominal.stats};
  return report;
}
