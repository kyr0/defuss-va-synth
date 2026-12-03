import { RingBuffer } from 'ringbuf.js';

export const CHUNK = 128;
export const CTRL = { active:0, wake:1, underruns:2, missingFrames:3, queue:4, late:5, rejected:6, playSeq:7, playLo:8, playHi:9, offsetLo:14, offsetHi:15, lowWater:16 } as const;
const BINS = 256;
const HEADER_BYTES = 68;
function timeBin(us:number):number {
  if(us<=2048) return Math.max(0,Math.ceil(us/16)-1);
  if(us<=10240) return 127+Math.ceil((us-2048)/128);
  return Math.min(BINS-1,191+Math.ceil((us-10240)/1024));
}
function upperMicros(bin:number):number {
  if(bin<128) return (bin+1)*16;
  if(bin<192) return 2048+(bin-127)*128;
  return 10240+(bin-191)*1024;
}
export interface PipeStorage { audio: SharedArrayBuffer; control: SharedArrayBuffer }
export function allocatePipe(frames:number): PipeStorage {
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > 65536) throw new RangeError('Invalid audio ring size');
  const control = new SharedArrayBuffer(HEADER_BYTES+2*BINS*4);
  new Int32Array(control)[CTRL.offsetHi] = -1; // First active worklet quantum establishes the clock.
  new Int32Array(control)[CTRL.lowWater] = frames;
  return {audio: RingBuffer.getStorageForCapacity(frames * 2, Float32Array), control};
}

/** A single producer and consumer exchange complete stereo frames, including across wrap. */
export class AudioPipe {
  readonly control: Int32Array;
  readonly produced: BigInt64Array;
  private ring: RingBuffer;
  private hist: Int32Array;
  private maxMicros: Int32Array;
  private lowWater = Infinity;
  private lastPlayback = 0;
  private lastContextOffset: number | undefined;
  private scratch = new Float32Array(CHUNK*2);
  constructor(storage: PipeStorage) {
    this.ring = new RingBuffer(storage.audio,Float32Array);
    this.control = new Int32Array(storage.control,0,17);
    this.produced = new BigInt64Array(storage.control,48,1);
    this.maxMicros = new Int32Array(storage.control,40,2);
    this.hist = new Int32Array(storage.control,HEADER_BYTES,2*BINS);
  }
  get availableFrames(): number { return this.ring.availableRead() / 2; }
  get writableFrames(): number { return this.ring.availableWrite() / 2; }
  write(left:Float32Array,right:Float32Array,count:number): void {
    if (!Number.isSafeInteger(count) || count<0 || count>left.length || count>right.length || count>this.writableFrames) throw new RangeError('Invalid audio ring write');
    let offset=0;
    while (offset<count) {
      const n=Math.min(count-offset,CHUNK);
      for(let i=0;i<n;i++) { this.scratch[2*i]=left[offset+i]!; this.scratch[2*i+1]=right[offset+i]!; }
      if (this.ring.push(this.scratch,n*2)!==n*2) throw new Error('Concurrent audio producer');
      offset+=n;
    }
  }
  /** Audio thread: no waits, temporary views, allocations or fixed-quantum assumption. */
  read(left:Float32Array,right:Float32Array): number {
    const queued=this.availableFrames;
    const available=Math.min(queued,left.length,right.length);
    const remaining=queued-available;
    if (remaining<this.lowWater) {
      this.lowWater=remaining;
      Atomics.store(this.control,CTRL.lowWater,remaining);
    }
    let offset=0;
    while (offset<available) {
      const n=Math.min(available-offset,CHUNK);
      this.ring.pop(this.scratch,2*n);
      for(let i=0;i<n;i++) { left[offset+i]=this.scratch[2*i]!; right[offset+i]=this.scratch[2*i+1]!; }
      offset+=n;
    }
    if(offset<left.length) left.fill(0,offset);
    if(offset<right.length) right.fill(0,offset);
    return offset;
  }
  publishPlayback(frames:number,contextOffset:number): void {
    Atomics.add(this.control,CTRL.playSeq,1);
    Atomics.store(this.control,CTRL.playLo,frames>>>0);
    Atomics.store(this.control,CTRL.playHi,Math.floor(frames/0x100000000));
    Atomics.store(this.control,CTRL.offsetLo,contextOffset>>>0);
    Atomics.store(this.control,CTRL.offsetHi,Math.floor(contextOffset/0x100000000));
    Atomics.add(this.control,CTRL.playSeq,1);
  }
  private readPlayback(): void {
    for (let attempt=0;attempt<4;attempt++) {
      const sequence=Atomics.load(this.control,CTRL.playSeq);
      const hi=Atomics.load(this.control,CTRL.playHi), lo=Atomics.load(this.control,CTRL.playLo)>>>0;
      const offsetHi=Atomics.load(this.control,CTRL.offsetHi), offsetLo=Atomics.load(this.control,CTRL.offsetLo)>>>0;
      if ((sequence&1)===0 && Atomics.load(this.control,CTRL.playSeq)===sequence) {
        this.lastPlayback=hi*0x100000000+lo;
        this.lastContextOffset=offsetHi<0 ? undefined : offsetHi*0x100000000+offsetLo;
        return;
      }
    }
  }
  get outputFrames(): number { this.readPlayback(); return this.lastPlayback; }
  get contextFrameOffset(): number | undefined { this.readPlayback(); return this.lastContextOffset; }
  /** One writer per histogram. Fine bins below 2 ms, then 128 us and 1024 us bins; overflow uses the observed maximum. */
  recordMicros(side:'producer'|'worklet',microseconds:number):void {
    const group=side==='producer' ? 0 : 1;
    const duration=Math.max(0,Math.ceil(microseconds));
    const bin=timeBin(duration);
    if (duration>Atomics.load(this.maxMicros,group)) Atomics.store(this.maxMicros,group,duration);
    Atomics.add(this.hist,group*BINS+bin,1);
  }
  timing(side:'producer'|'worklet'):{samples:number;p99UpperUs:number;maxUs:number} {
    const group=side==='producer'?0:1, offset=group*BINS;
    let samples=0;
    for(let i=0;i<BINS;i++) samples+=Atomics.load(this.hist,offset+i)>>>0;
    const maxUs=Atomics.load(this.maxMicros,group)>>>0;
    let accumulated=0, p99UpperUs=0;
    for(let i=0;samples>0 && i<BINS;i++) {
      accumulated+=Atomics.load(this.hist,offset+i)>>>0;
      if(accumulated>=Math.ceil(samples*.99)) { p99UpperUs=i===BINS-1?maxUs:Math.min(maxUs,upperMicros(i)); break; }
    }
    return {samples,p99UpperUs,maxUs};
  }
  wake(): void { Atomics.add(this.control,CTRL.wake,1); Atomics.notify(this.control,CTRL.wake,1); }
}
