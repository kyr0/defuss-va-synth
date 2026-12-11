import { openLa303Device } from '../la303/device.ts';
import { openLs101Device } from '../ls101/device.ts';
import { openDevice } from '../device.ts';
import { AudioPipe, CHUNK, CTRL } from './pipe.ts';
import { Session } from './session.ts';
import type { InitCommand, Reply, Request } from './protocol.ts';

const scope = self as unknown as {postMessage(message:Reply,transfer?:Transferable[]):void; onmessage:((event:MessageEvent<Request>)=>void)|null};
let session:Session|undefined, pipe:AudioPipe|undefined;
let initializing=false, closing=false, lastStats=0, busyMs=0;
const left=new Float32Array(CHUNK), right=new Float32Array(CHUNK);

function publishStats(now:number, force=false): void {
  if (!session || !pipe) return;
  Atomics.store(pipe.produced,0,BigInt(session.frame));
  Atomics.store(pipe.control,CTRL.queue,session.queue.size);
  Atomics.store(pipe.control,CTRL.late,session.queue.lateEvents);
  Atomics.store(pipe.control,CTRL.rejected,session.queue.droppedBatches);
  // VERIFIED: renderBusyMs is this worker's cumulative render time. Several instruments are several workers, so their sum can
  // exceed wall time only when they run on different cores.
  if (force || now-lastStats>=250) { lastStats=now; scope.postMessage({type:'stats',values:{...session.stats(),renderBusyMs:busyMs}}); }
}
function block(): void {
  const count=Math.min(CHUNK,pipe!.writableFrames);
  if (!count) return;
  const started=performance.now();
  session!.renderInto(left,right,count);
  pipe!.write(left,right,count);
  const ended=performance.now();
  pipe!.recordMicros('producer',(ended-started)*1000);
  busyMs+=ended-started;
  // MIDI out goes with each block, so the page sees a display change within one block of its audio.
  // VERIFIED: docs/jl8000/browser_check.py follows the display and LEDs this way.
  const sent=session!.takeMidiOut();
  if(sent.length) scope.postMessage({type:'midi',bytes:sent},[sent.buffer]);
  publishStats(ended);
}
function dispose(): void {
  closing=true;
  if(pipe) { Atomics.store(pipe.control,CTRL.active,-1); pipe.wake(); }
  session?.close(); session=undefined;
}
// Timers scheduled repeatedly may be clamped to 4 ms, longer than a common audio quantum.
const yieldChannel = new MessageChannel();
let resume: (()=>void) | undefined;
yieldChannel.port1.onmessage=()=>{ const callback=resume; resume=undefined; callback?.(); };
function yieldForCommands(): Promise<void> {
  return new Promise(resolve=>{ resume=resolve; yieldChannel.port2.postMessage(0); });
}
async function renderLoop(): Promise<void> {
  try {
    while (!closing && pipe) {
      // Capture the sequence before reading availability to avoid losing a notification.
      const observed=Atomics.load(pipe.control,CTRL.wake);
      if (pipe.writableFrames===0) {
        if (typeof Atomics.waitAsync==='function') {
          const wait=Atomics.waitAsync(pipe.control,CTRL.wake,observed,1000);
          if (wait.async) await wait.value;
        } else await new Promise(resolve=>setTimeout(resolve,2));
        continue;
      }
      const limit=Math.min(4,Math.ceil(pipe.writableFrames/CHUNK));
      for (let i=0;i<limit && !closing;i++) block();
      // A slow device must still yield its worker event loop for MIDI and cancellation.
      await yieldForCommands();
    }
  } catch(error) {
    dispose(); scope.postMessage({type:'fatal',error:String(error)});
  }
}
async function start(cmd:InitCommand): Promise<void> {
  if(initializing||session||closing) throw new Error('Invalid worker initialization');
  initializing=true;
  pipe=new AudioPipe(cmd.pipe);
  const base=new URL(cmd.base);
  const device=cmd.model==='la303' ? await openLa303Device(cmd.rate,base,cmd.firmware.byteLength ? cmd.firmware : undefined)
    : cmd.model==='ls101' ? await openLs101Device(cmd.rate,base,cmd.preroll)
    : await openDevice(cmd.model,cmd.firmware,cmd.rate,base,cmd.mode,true,cmd.allowUnverified===true);
  if(closing) { device.close(); throw new Error('Synth closed during initialization'); }
  session=new Session(device,cmd.preroll);
  if(cmd.initialEvents) session.schedule(cmd.initialEvents);
  // The consumer starts only after the entire lookahead is available.
  while(pipe.writableFrames>0) block();
  publishStats(performance.now(),true);
  Atomics.store(pipe.control,CTRL.active,1);
  void renderLoop();
}
scope.onmessage=async({data:cmd})=>{
  try {
    if(cmd.op==='init') await start(cmd);
    else if(cmd.op==='close') dispose();
    else {
      if(!session||closing) throw new Error('Synth is unavailable');
      if(cmd.op==='schedule') session.schedule(cmd.events);
      else if(cmd.op==='send') session.send(cmd.bytes);
      else session.clear();
      publishStats(performance.now());
    }
    scope.postMessage({type:'ack',id:cmd.id});
  } catch(error) {
    if(cmd.op==='init') dispose();
    else publishStats(performance.now());
    scope.postMessage({type:'ack',id:cmd.id,error:String(error)});
  }
};
