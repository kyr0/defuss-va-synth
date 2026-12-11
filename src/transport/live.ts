import { allocatePipe, AudioPipe, CTRL } from './pipe.ts';
import type { Command, Reply } from './protocol.ts';
import { assetURL, validatePreroll, type DeviceOptions } from './session.ts';
import { secondsToFrames, type ScheduledMidi, type TimedMidi } from './events.ts';

type WiredAnalog = Pick<DeviceOptions,'firmware'|'assetBase'|'initialEvents'|'prerollFrames'> & {model:'ls101' | 'la303'; mode?:never; allowUnverifiedFirmware?:never};
export type LiveOptions = (DeviceOptions | WiredAnalog) & {
  context: AudioContext;
  /** Output frames of producer lookahead. Higher values tolerate longer scheduling pauses. */
  latencyFrames?: number;
  /** Cancel local firmware loading and terminate its dedicated worker. */
  signal?: AbortSignal;
  bootTimeoutMs?: number;
}
const installed = new WeakMap<AudioContext,Map<string,Promise<void>>>();
function installWorklet(context: AudioContext,url: URL): Promise<void> {
  let cache=installed.get(context);
  if(!cache) { cache=new Map(); installed.set(context,cache); }
  let task=cache.get(url.href);
  if(!task) {
    task=context.audioWorklet.addModule(url.href).catch(error=>{cache!.delete(url.href); throw error;});
    cache.set(url.href,task);
  }
  return task;
}

export class VaSynth {
  readonly output: AudioWorkletNode;
  private pipe: AudioPipe;
  private worker: Worker;
  private nextId=0;
  private requests=new Map<number,{resolve:()=>void; reject:(reason:Error)=>void}>();
  private telemetry: Record<string,number>={};
  private error: Error|undefined;
  private closing: Promise<void>|undefined;
  private finished=false;
  private midiListener: ((bytes: Uint8Array) => void) | undefined;
  private early: Uint8Array[] = [];
  private earlyBytes = 0;
  /** Called with the MIDI the instrument sends (whole messages, in order), about one render block ahead of the audio.
   *  What it sent before a listener was set, such as during open()'s preroll, is kept (the newest 1 MiB) and delivered
   *  when one is. VERIFIED: docs/jl8000/browser_check.py reads the display a 4 s preroll's boot left. */
  get onmidiout() { return this.midiListener; }
  set onmidiout(listener: ((bytes: Uint8Array) => void) | undefined) {
    this.midiListener = listener;
    if (!listener) return;
    const early = this.early;
    this.early = []; this.earlyBytes = 0;
    for (const bytes of early) listener(bytes);
  }
  private midiOut(bytes: Uint8Array): void {
    if (this.midiListener) { this.midiListener(bytes); return; }
    this.early.push(bytes); this.earlyBytes += bytes.length;
    while (this.earlyBytes > 1024 * 1024) this.earlyBytes -= this.early.shift()!.length;
  }

  protected constructor(private ctx:AudioContext,base:URL,storage:ReturnType<typeof allocatePipe>) {
    this.pipe=new AudioPipe(storage);
    this.output=new AudioWorkletNode(ctx,'defuss-va-output-v1',{
      numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:storage,
    });
    try { this.worker=new Worker(new URL('worker.js',base),{type:'module',name:'defuss-va-render'}); }
    catch (error) { Atomics.store(this.pipe.control,CTRL.active,-1); this.output.disconnect(); this.output.port.close(); throw error; }
    this.worker.onmessage=({data}:MessageEvent<Reply>)=>{
      if(data.type==='fatal') this.fail(new Error(data.error));
      else if(data.type==='stats') this.telemetry=data.values;
      else if(data.type==='midi') this.midiOut(data.bytes);
      else {
        const entry=this.requests.get(data.id);
        if(!entry) return;
        this.requests.delete(data.id);
        if(data.error) entry.reject(new Error(data.error)); else entry.resolve();
      }
    };
    this.worker.onerror=event=>this.fail(new Error(event.message || 'Render worker failed'));
    this.worker.onmessageerror=()=>this.fail(new Error('Invalid render-worker message'));
    this.output.onprocessorerror=()=>this.fail(new Error('AudioWorklet failed'));
  }

  static async open(options:LiveOptions):Promise<VaSynth> {
    if (globalThis.crossOriginIsolated!==true || typeof SharedArrayBuffer==='undefined') throw new Error('Shared audio requires a cross-origin-isolated page (COOP: same-origin and COEP: require-corp)');
    if (options.context.state==='closed') throw new Error('AudioContext is closed');
    if (options.signal?.aborted) throw new DOMException('Synth loading cancelled','AbortError');
    const rate=options.context.sampleRate;
    const preroll=validatePreroll(options.prerollFrames ?? (options.model==='jp8000' ? 2*rate : 0),rate);
    const latency=options.latencyFrames ?? 512;
    if (!Number.isSafeInteger(latency)||latency<128||latency>65536) throw new RangeError('latencyFrames must be 128 through 65536');
    const timeout=options.bootTimeoutMs ?? 180000;
    if(!Number.isFinite(timeout)||timeout<=0||timeout>2147483647) throw new RangeError('Invalid bootTimeoutMs');
    const base=assetURL(options.assetBase);
    let synth: VaSynth | undefined;
    let rejectStartup!: (error: Error) => void;
    const stopped = new Promise<never>((_,reject)=>{ rejectStartup=reject; });
    const stop = (error:Error) => { synth?.fail(error); rejectStartup(error); };
    const abort = () => stop(new DOMException('Synth loading cancelled','AbortError'));
    options.signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(()=>stop(new Error('Firmware boot timed out')),timeout);
    try {
      const firmware=Uint8Array.from(options.firmware);
      await Promise.race([installWorklet(options.context,new URL('worklet.js',base)),stopped]);
      const storage=allocatePipe(latency);
      synth=new VaSynth(options.context,base,storage);
      await Promise.race([synth.post({op:'init',model:options.model,firmware,rate,base:base.href,mode:options.mode,pipe:storage,initialEvents:options.initialEvents,preroll,allowUnverified:options.allowUnverifiedFirmware===true},[firmware.buffer]),stopped]);
      return synth;
    } catch (error) { synth?.fail(error instanceof Error ? error : new Error(String(error))); throw error; }
    finally { clearTimeout(timer); options.signal?.removeEventListener('abort',abort); }
  }

  private post(command: Command, transfer: Transferable[]=[]): Promise<void> {
    if (this.finished || (this.closing && command.op!=='close')) return Promise.reject(this.error ?? new Error('Synth is closed'));
    const id=++this.nextId;
    return new Promise((resolve,reject)=>{
      this.requests.set(id,{resolve,reject});
      try { this.worker.postMessage({...command,id},transfer); }
      catch(error) { this.requests.delete(id); reject(error); }
    });
  }
  private fail(reason: Error, failure = true): void {
    if(this.finished) return;
    if (failure) this.error=reason;
    this.finished=true;
    Atomics.store(this.pipe.control,CTRL.active,-1); this.pipe.wake();
    this.worker.terminate(); this.output.disconnect(); this.output.port.close();
    for (const {reject} of this.requests.values()) reject(reason);
    this.requests.clear();
  }
  schedule(events:readonly ScheduledMidi[]):Promise<void> { return this.post({op:'schedule',events}); }
  /**
   * Absolute AudioContext seconds. Snapshot the clock at submission; a later underrun delays
   * already queued notes. Before the first active quantum the current context time is the epoch.
   * Already rendered targets deliver on the first unrendered frame and count as late.
   */
  async scheduleTimed(events:readonly TimedMidi[]):Promise<void> {
    const offset=this.pipe.contextFrameOffset ?? Math.round(this.ctx.currentTime*this.ctx.sampleRate);
    return this.schedule(secondsToFrames(events,this.ctx.sampleRate,offset));
  }
  send(bytes:Uint8Array):Promise<void> { return this.post({op:'send',bytes}); }
  clear():Promise<void> { return this.post({op:'clear'}); }
  get failure(): Error | undefined { return this.error; }
  stats():Record<string,number> {
    const control=this.pipe.control;
    const producer=this.pipe.timing('producer'), worklet=this.pipe.timing('worklet');
    return {...this.telemetry, producerBlocks:producer.samples, producerP99UpperUs:producer.p99UpperUs,producerMaxUs:producer.maxUs,
      timedWorkletQuanta:worklet.samples,workletP99UpperUs:worklet.p99UpperUs,workletMaxUs:worklet.maxUs, frame:Number(Atomics.load(this.pipe.produced,0)), bufferedFrames:this.pipe.availableFrames,
      lowWaterFrames:Atomics.load(control,CTRL.lowWater),
      contextFrameOffset:this.pipe.contextFrameOffset ?? Math.round(this.ctx.currentTime*this.ctx.sampleRate),
      queuedEvents:Atomics.load(control,CTRL.queue), lateEvents:Atomics.load(control,CTRL.late)>>>0,
      droppedBatches:Atomics.load(control,CTRL.rejected)>>>0, underruns:Atomics.load(control,CTRL.underruns)>>>0,
      underrunFrames:Atomics.load(control,CTRL.missingFrames)>>>0,outputFrames:this.pipe.outputFrames};
  }
  close():Promise<void> {
    if(this.closing) return this.closing;
    if(this.finished) return Promise.resolve();
    this.output.disconnect();
    this.closing=new Promise<void>((resolve)=>{
      const finish=()=>{ this.fail(new Error('Synth closed'),false); resolve(); };
      const timer=setTimeout(finish,250);
      void this.post({op:'close'}).catch(()=>{}).finally(()=>{clearTimeout(timer);finish();});
    });
    return this.closing;
  }
}
