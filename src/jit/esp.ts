import { Body, build, dispatch } from './wasm.ts';

// Wasm integer instructions used below follow the WebAssembly binary opcode table.
const LT=0x48, GE=0x4e, SELECT=0x1b, ADD=0x6a, SUB=0x6b, MUL=0x6c;
const AND=0x71, OR=0x72, XOR=0x73, SHL=0x74, SHR=0x75;
const CYCLES=384;
const REPLACES_IRAM_INPUT=new Set([
  0x08,0x0c,0x18,0x1c,0x20,0x24,0x38,0x3c,0x40,0x44,0x48,0x4c,0x58,0x5c,0x68,0x6c,0x78,0x7c
]);

type Registers = { current:number; history:number[]; pool:number[]; accAt:number; histAt:number };
class Core {
  readonly accumulators: Registers[];
  readonly offset: number;
  readonly lastA: number;
  readonly lastB: number;
  readonly last30: number;
  readonly skip: number;
  private stepsSinceCondition = 0;
  private readonly a: number;
  private readonly b: number;
  private readonly address: number;
  readonly words: Uint32Array;
  constructor(private readonly emit: Body, private readonly core: Uint32Array, private readonly shared: Uint32Array, memory: WebAssembly.Memory, private readonly parameters=0) {
    const e = emit;
    this.words = new Uint32Array(memory.buffer,core[7],CYCLES);
    this.offset=e.local(); this.lastA=e.local(); this.lastB=e.local(); this.skip=e.local(); this.last30=e.local();
    this.a=e.local(); this.b=e.local(); this.address=e.local();
    e.assign(this.offset,core[6]); e.assign(this.lastA,core[1]); e.assign(this.lastB,core[2]);
    e.assign(this.skip,core[3]); e.assign(this.last30,core[4],0x2d,0);
    this.accumulators = [8,10].map(i=>{
      const pool=[e.local(),e.local(),e.local(),e.local()];
      e.assign(pool[0],core[i]);
      for(let j=0;j<3;j++) e.assign(pool[j+1],core[i+1]+4*j);
      return {current:pool[0], history:pool.slice(1), pool, accAt:core[i], histAt:core[i+1]};
    });
  }
  private indexed(mem: number) {
    const e=this.emit;
    e.get(this.offset); e.constant(mem); e.op(ADD); e.constant(255); e.op(AND); e.constant(2); e.op(SHL);
  }
  private sat(local:number) {
    const e=this.emit;
    e.constant(-8388608); e.get(local); e.get(local); e.constant(-8388608); e.op(LT, SELECT); e.set(this.a);
    e.constant(8388607); e.get(this.a); e.get(this.a); e.constant(8388607); e.op(GE,SELECT);
  }
  private storeIndexed(base:number, mem:number) {
    this.indexed(mem); this.emit.get(this.a); this.emit.memory(0x36,base);
  }
  private skipValue() {
    const e=this.emit;
    if(this.stepsSinceCondition>=10) e.constant(0);
    else { e.get(this.skip); if(this.stepsSinceCondition){e.constant(this.stepsSinceCondition);e.op(SHR);} }
  }
  step(pc:number) {
    const e=this.emit, w=this.words[pc], slot=pc%3;
    if(w) {
      const op=(w>>>16)&0x7c, mem=(w>>>10)&255, shifted=(w>>>8)&3, coef=w&255;
      const A=this.accumulators[0], B=this.accumulators[1];
      let dest=0, clear=false, shift=[7,6,5,3][shifted];
      // Coefficients on ordinary operations are read from live program memory at execution.
      // Other operations specialize on these bits and force a recompile on an edit.
      const gain=()=>{ e.load(this.parameters?this.parameters+2*pc:this.core[7]+4*pc,0x2c,0); };
      // Stores, GRAM reads and DMAC replace their operand before multiplying.
      // Omitting those redundant Wasm loads also eliminates their bounds checks.
      const readsRam=!REPLACES_IRAM_INPUT.has(op)
        && !(op===0x30 && (coef&4))
        && !(op===0x34 && ((mem>=0xa0 && mem<0xb0) || (mem>=0xc0 && ((mem&15)===6 || (mem&15)>=10))));
      if(readsRam){
        if(mem>=1&&mem<=4)e.constant([0,16,1024,65536,4194304][mem]);
        else {this.indexed(mem);e.memory(0x28,this.core[0]);}
        e.set(this.a);
      }
      const pipe=(acc:Registers)=>acc.history[slot];
      const saturated=(acc:Registers)=>{this.sat(pipe(acc));e.set(this.a);};
      const iram=()=>this.storeIndexed(this.core[0],mem);
      let customGain=false;
      switch(op) {
      case 0x00: case 0x04: case 0x10: case 0x14:
        dest=(op&16)?1:0;clear=(op&4)!==0;break;
      case 0x08: case 0x0c: case 0x18: case 0x1c: case 0x58: case 0x5c:
        dest=(op===0x5c || (op<0x20 && (op&16)!==0))?1:0;
        clear=op<0x20; saturated((op&4)?B:A);iram();break;
      case 0x20: case 0x24:
        dest=shifted>>1;clear=op===0x24;shift=(shifted&1)?6:7;
        this.indexed(mem);e.memory(0x28,this.shared[0]);e.set(this.a);break;
      case 0x30: {
        dest=(coef>>1)&1;clear=!(coef&1); const special=(coef&28)===28;
        if(coef&4){saturated(this.accumulators[dest]);if(special){e.constant(8388607);e.constant(-8388608);e.get(this.a);e.constant(0);e.op(GE,SELECT);e.set(this.a);}iram();}
        const index=coef>>5;
        if(index===6){e.load(this.shared[3]);e.constant(11);e.op(SHL);e.constant(0x7fffff);e.op(AND);}
        else e.load(this.shared[2]+4*(index===7?5:index));
        e.set(this.b);
        if((coef&8)&&!special){e.constant(0);e.get(this.b);e.op(SUB);e.set(this.b);}
        if((coef&16)&&!special){
          e.get(this.b);e.constant(0x7fffff);e.op(AND);e.constant(-1);e.op(XOR);e.set(this.address);
          e.get(this.address);e.constant(0x7fffff);e.op(AND);e.get(this.address);e.get(this.b);e.constant(0);e.op(GE,SELECT);e.set(this.b);
        }
        e.get(this.b);e.set(this.lastB);e.get(this.b);e.constant(16);e.op(SHR,0xc0);e.set(this.b);customGain=true;break;
      }
      case 0x34: {
        if(mem>=0xa0&&mem<0xb0){e.constant(0);this.sat(pipe((mem&1)?B:A));e.memory(0x36,this.shared[2]+4*((mem>>1)&7));
          // sat uses a scratch local. This instruction leaves its original multiply input intact.
          this.indexed(mem);e.memory(0x28,this.core[0]);e.set(this.a);
        }
        if(mem>=0xc0){dest=(mem>>5)&1;clear=(mem&16)!==0;const reg=this.accumulators[dest];
          switch(mem&15){
          case 6:
            e.get(this.lastA);e.constant(7);e.op(SHR);e.set(this.a);
            e.get(this.lastB);e.constant(9);e.op(SHR);e.constant(127);e.op(AND);gain();e.get(this.last30);e.op(SELECT);e.set(this.b);customGain=true;break;
          case 7:e.save(this.shared[3],pipe(reg));break;
          case 10:case 11:
            e.constant(0);this.sat(pipe(reg));e.memory(0x36,(mem&15)===10?this.shared[1]:this.shared[5]);
            this.indexed(mem);e.memory(0x28,this.core[0]);e.set(this.a);break;
          case 12:case 13:case 14:case 15:e.assign(this.a,this.shared[4]);this.storeIndexed(this.core[0],mem|0xf0);break;
          }
        }
        break;
      }
      case 0x38:case 0x3c:saturated(op===0x38?A:B);this.storeIndexed(this.shared[0],mem);break;
      case 0x40:case 0x44:e.get(pipe(A));e.sign(24);e.set(this.a);iram();clear=op===0x44;break;
      case 0x48:case 0x4c:saturated(A);e.constant(0);e.get(this.a);e.get(this.a);e.constant(0);e.op(LT,SELECT);e.set(this.a);iram();clear=op===0x4c;break;
      case 0x50:clear=true;break;
      case 0x60:case 0x64:case 0x70:case 0x74:
        e.get(this.a);e.constant(-1);e.op(XOR);e.constant(0x7fffff);e.op(AND);e.set(this.a);clear=(op&4)!==0;break;
      case 0x68:case 0x6c:case 0x78:case 0x7c:
        saturated(A);iram();e.get(this.a);e.constant(-1);e.op(XOR);e.get(this.a);e.get(this.a);e.constant(0);e.op((op&16)?LT:GE,SELECT);e.constant(0x7fffff);e.op(AND);e.set(this.a);clear=(op&4)!==0;break;
      }
      if(this.stepsSinceCondition<10){e.constant(0);e.get(this.a);this.skipValue();e.constant(1);e.op(AND,SELECT);e.set(this.a);}
      e.get(this.a);e.set(this.lastA);e.constant(op===0x30?1:0);e.set(this.last30);
      const acc=this.accumulators[dest];
      // Four scalar locals hold the current value and the three-cycle delayed versions.
      // Slots rotate at compile time. No per-instruction stores or pipeline indices survive.
      const old=acc.current;
      const next=acc.pool.find(x=>x!==acc.history[(slot+1)%3] && x!==acc.history[(slot+2)%3])!;
      if(!clear)e.get(old);
      e.get(this.a);e.sign(24);if(customGain)e.get(this.b);else gain();e.op(MUL);if(this.parameters)e.load(this.parameters+2*pc+1,0x2d,0);else e.constant(shift);e.op(SHR);
      if(!clear)e.op(ADD);e.sign(30);e.set(next);acc.current=next;
      if(op===0x50){this.skipValue();e.constant(1);e.op(SHR);e.constant(0x3c0);e.constant(0x30);e.get(next);e.constant(0);e.op(LT,SELECT,OR);e.set(this.skip);this.stepsSinceCondition=-1;}
    }
    this.stepsSinceCondition++;
    for(const a of this.accumulators) a.history[slot]=a.current;
  }
  finish() {
    const e=this.emit;
    for(const a of this.accumulators){e.save(a.accAt,a.current);for(let i=0;i<3;i++)e.save(a.histAt+4*i,a.history[i]);}
    this.skipValue();e.set(this.skip);e.save(this.core[3],this.skip);
    e.save(this.core[1],this.lastA);e.save(this.core[2],this.lastB);e.save(this.core[4],this.last30,0x3a,0);
    e.constant(0);e.constant(CYCLES);e.memory(0x36,this.core[5]);
  }
}

type Tick = (eram:number,control:number,pc:number)=>void;
const EQ=0x46, NE=0x47, LE_U=0x4d, SHR_U=0x76, IF=0x04, ELSE=0x05, END=0x0b, VOID=0x40;
/** Control half of ERAM::tickCycle: which transactions are pending and where they latch and commit. */
export type EramControl = { activeNext:boolean; start:number; activeCurrent:boolean; commit:number };
type EramEvent = { start:boolean; add:number; commit:boolean; latch:boolean };
/** Advance the control state by one cycle exactly like ERAM::tickCycle and report its data-path effects. */
export function eramCycle(s:EramControl, ctrl:number, pc:number): EramEvent {
  const stage=pc-s.start;
  const event={start:false,add:0,commit:false,latch:false};
  if(!s.activeNext && (ctrl&0x18)){ s.activeNext=true; s.start=pc; event.start=true; }
  else if(s.activeNext && stage>0 && stage<=4) event.add=ctrl<<((stage-1)*5);
  if(s.activeCurrent && pc===s.commit){ s.activeCurrent=false; event.commit=true; }
  // A start in this cycle resets the stage to zero.
  if(s.activeNext && !event.start && stage===5){
    s.activeCurrent=true; s.commit=(s.start+10)&0xffff; s.activeNext=false; event.latch=true;
  }
  return event;
}
/** Byte addresses of ERAM fields, descriptor words 37 to 47 plus the shared words. */
type EramAt = { raw:number; data:number; pos:number; eff:number; imm:number; high:number; wln:number; commit:number;
  start:number; modeC:number; modeN:number; activeC:number; activeN:number; readLatch:number; writeLatch:number;
  varOffset:number; mask:number };
function eramAddresses(desc:Uint32Array):EramAt {
  return {raw:desc[37]!,data:desc[38]!,pos:desc[39]!,eff:desc[40]!,imm:desc[41]!,high:desc[42]!,wln:desc[43]!,
    commit:desc[44]!,start:desc[45]!,modeC:desc[46]!,modeN:desc[47]!,activeN:desc[33]!,activeC:desc[34]!,
    readLatch:desc[28]!,writeLatch:desc[29]!,varOffset:desc[27]!,mask:(1<<desc[31]!)-1};
}
export function readEramControl(memory:WebAssembly.Memory, at:EramAt):EramControl {
  const u8=new Uint8Array(memory.buffer), view=new DataView(memory.buffer);
  return {activeNext:u8[at.activeN]!==0,start:view.getUint16(at.start,true),activeCurrent:u8[at.activeC]!==0,commit:view.getUint16(at.commit,true)};
}

/**
 * ERAM transactions scheduled at compile time from a known entry control state. Only the cycles that start,
 * accumulate, commit or latch a transaction emit code; the data path stays in locals for the segment.
 */
class StaticEram {
  private readonly imm:number; private readonly modeN:number; private readonly modeC:number;
  private readonly eff:number; private readonly high:number; private readonly wln:number;
  private started=false; private added=false; private latched=false;
  constructor(private readonly e:Body, private readonly at:EramAt, private readonly s:EramControl) {
    this.imm=e.local(); this.modeN=e.local(); this.modeC=e.local(); this.eff=e.local(); this.high=e.local(); this.wln=e.local();
    e.assign(this.imm,at.imm); e.assign(this.modeN,at.modeN,0x2d,0); e.assign(this.modeC,at.modeC,0x2d,0);
    e.assign(this.eff,at.eff); e.assign(this.high,at.high); e.assign(this.wln,at.wln);
  }
  tick(ctrl:number, pc:number) {
    const e=this.e, event=eramCycle(this.s,ctrl,pc);
    if(event.start){ this.started=true; e.constant(ctrl); e.set(this.modeN); e.constant(0); e.set(this.imm); }
    if(event.add){ this.added=true; e.get(this.imm); e.constant(event.add); e.op(ADD); e.set(this.imm); }
    if(event.commit){
      e.get(this.modeC); e.constant(0x10); e.op(EQ,IF,VOID);
      // eram[eff & mask] = rawWrites ? writeLatchNext : crunch(writeLatchNext)
      this.address(); e.get(this.wln); this.crunch(); e.load(this.at.raw,0x2d,0); e.op(SELECT); e.memory(0x36,this.at.data);
      e.op(ELSE);
      e.constant(0); this.address(); e.memory(0x28,this.at.data); e.sign(24); e.memory(0x36,this.at.readLatch);
      e.op(END);
    }
    if(event.latch){
      this.latched=true;
      e.get(this.modeN); e.set(this.modeC);
      e.assign(this.wln,this.at.writeLatch);
      e.get(this.modeN); e.constant(0x18); e.op(EQ,IF,VOID);
      // eff = pos + (varOffset >> 12) + ((imm >> 1) & 1); high = imm & 0x100
      e.load(this.at.pos); e.load(this.at.varOffset); e.constant(12); e.op(SHR,ADD);
      e.get(this.imm); e.constant(1); e.op(SHR_U); e.constant(1); e.op(AND,ADD); e.set(this.eff);
      e.get(this.imm); e.constant(0x100); e.op(AND); e.set(this.high);
      e.op(ELSE);
      e.load(this.at.pos); e.get(this.imm); e.op(ADD); e.set(this.eff);
      e.op(END);
      // The high-offset bank depends on the ring position at latch time.
      e.get(this.high); e.op(IF,VOID);
      e.get(this.eff); e.constant(0x40000); e.constant(0xc0000); e.load(this.at.pos); e.constant(0x4000); e.op(LE_U,SELECT,ADD); e.set(this.eff);
      e.op(END);
    }
  }
  private address() { const e=this.e; e.get(this.eff); e.constant(this.at.mask); e.op(AND); e.constant(2); e.op(SHL); }
  /** Push crunch(writeLatchNext): the 16-bit ERAM compression keeps 22, 24, 26 or 28 high bits. */
  private crunch() {
    const e=this.e;
    e.get(this.wln);
    e.constant(0xFFFFFC00|0); e.constant(0xFFFFFF00|0); e.constant(0xFFFFFFC0|0); e.constant(0xFFFFFFF0|0);
    this.differs(5); e.op(SELECT); this.differs(3); e.op(SELECT); this.differs(1); e.op(SELECT);
    e.op(AND);
  }
  /** ((x << k) & 0xc00000) != ((x >> 1) & 0x400000) * 3 */
  private differs(k:number) {
    const e=this.e;
    e.get(this.wln); e.constant(k); e.op(SHL); e.constant(0xc00000); e.op(AND);
    e.get(this.wln); e.constant(1); e.op(SHR); e.constant(0x400000); e.op(AND); e.constant(3); e.op(MUL);
    e.op(NE);
  }
  finish(entry:EramControl) {
    const e=this.e, at=this.at, s=this.s;
    const flag=(address:number,value:boolean)=>{ e.constant(0); e.constant(value?1:0); e.memory(0x3a,address,0); };
    if(s.activeNext!==entry.activeNext) flag(at.activeN,s.activeNext);
    if(s.activeCurrent!==entry.activeCurrent) flag(at.activeC,s.activeCurrent);
    if(this.started){ e.constant(0); e.constant(s.start); e.memory(0x3b,at.start,1); e.save(at.modeN,this.modeN,0x3a,0); }
    if(this.started || this.added) e.save(at.imm,this.imm);
    if(this.latched){
      e.constant(0); e.constant(s.commit); e.memory(0x3b,at.commit,1);
      e.save(at.modeC,this.modeC,0x3a,0); e.save(at.eff,this.eff); e.save(at.high,this.high); e.save(at.wln,this.wln);
    }
  }
}

function compile(memory:WebAssembly.Memory, desc:Uint32Array, tick:Tick,start:number,end:number,entry:EramControl|undefined) {
  const shared=desc.subarray(24);
  const words=[desc.subarray(0,12),desc.subarray(12,24)].map(core=>new Uint32Array(memory.buffer,core[7],CYCLES));
  for(const program of words){
    for(const word of program.subarray(start,end)){
      const op=(word>>>16)&0x7c,mem=(word>>>10)&255;
      // Delayed branches can desynchronize the two PCs. Preserve the interpreter's cycle order for these programs.
      if(op===0x34 && mem>=0xc0 && (mem&15)<4) return null;
    }
  }
  const segment=(eram:(emit:Body,ctrl:number,pc:number)=>void,finish?:(emit:Body)=>void)=>{
    const emit=new Body();
    const cores=[new Core(emit,desc.subarray(0,12),shared,memory,desc[35]),new Core(emit,desc.subarray(12,24),shared,memory,desc[36])];
    for(let pc=start;pc<end;pc++){
      eram(emit,(cores[1].words[pc]>>>23)&31,pc);
      cores[1].step(pc);cores[0].step(pc);
    }
    cores[0].finish();cores[1].finish();finish?.(emit);
    return emit;
  };
  const bodies:Body[]=[];
  if(!shared[7]) bodies.push(segment(()=>{}));
  else {
    if(!entry) throw new Error('ERAM segment without a predicted entry state');
    // Fast path: the entry control state matches the compile-time schedule.
    const at=eramAddresses(desc);
    let scheduled:StaticEram|undefined;
    bodies.push(segment((emit,ctrl,pc)=>{ scheduled??=new StaticEram(emit,at,{...entry}); scheduled.tick(ctrl,pc); },
      ()=>scheduled!.finish(entry)));
    // Any other entry state calls the original C++ method on each cycle that can change ERAM state.
    // For a pending transaction carried across a program rewrite, check its active flags even on zero-control cycles.
    bodies.push(segment((emit,ctrl,pc)=>{
      if(!(ctrl&24)){ emit.load(shared[9]!,0x2d,0); emit.load(shared[10]!,0x2d,0); emit.op(OR,IF,VOID); }
      emit.constant(shared[6]!);emit.constant(ctrl);emit.constant(pc);emit.op(0x10,0);
      if(!(ctrl&24))emit.op(END);
    }));
    const guard=new Body();
    const test=(address:number,value:number,op:number,align:number)=>{ guard.load(address,op,align); guard.constant(value); guard.op(EQ); };
    test(at.activeN,+entry.activeNext,0x2d,0); test(at.activeC,+entry.activeCurrent,0x2d,0); guard.op(AND);
    if(entry.activeNext){ test(at.start,entry.start,0x2f,1); guard.op(AND); }
    if(entry.activeCurrent){ test(at.commit,entry.commit,0x2f,1); guard.op(AND); }
    guard.op(IF,VOID); guard.call(1); guard.op(ELSE); guard.call(2); guard.op(END);
    bodies.push(guard);
  }
  const sharedMemory=typeof SharedArrayBuffer!=='undefined' && memory.buffer instanceof SharedArrayBuffer;
  const bytes=build(sharedMemory,bodies);
  const module=new WebAssembly.Module(bytes);
  const instance=new WebAssembly.Instance(module,{e:{m:memory,t:tick}});
  return {run:instance.exports.run as ()=>void,bytes:bytes.length};
}

/**
 * Segment entry states of the second frame run from the live state. A program in steady state repeats them, so
 * a transaction left pending by the previous program only costs the guarded generic path while it drains.
 */
function predictEram(program:Uint32Array, live:EramControl):EramControl[] {
  const state={...live}, entries:EramControl[]=[];
  for(let frame=0;frame<2;frame++){
    for(let pc=0;pc<CYCLES;pc++){
      if(frame && pc%SEGMENT===0) entries.push({...state});
      eramCycle(state,(program[pc]!>>>23)&31,pc);
    }
  }
  return entries;
}

// A single saved structural signature covers transient edits that revert before relinking.
// Compare exact normalized words. A hash collision could execute the wrong guest program.
function structuralWord(w:number) {
  if(w===0 || ((w>>>16)&0x7c)===0x30)return w;
  return ((w & ~255)|0x80000000)>>>0;
}
// 96 is a multiple of the three-cycle accumulator delay. Each segment materializes
// both cores' observable state before the next direct Wasm-to-Wasm call.
// Measured on the JP score: 96 renders about 20% faster than 48 and 15% faster than one 384-cycle function.
const SEGMENT=96;
type Fn=()=>void;
type Segment={signature:Uint32Array,run:Fn|null};
type Entry={signature:Uint32Array,run:Fn|null,segments:Segment[]};
export function createEspJit(timing:'cycle'|'desktop'='cycle') {
  const desktop=timing==='desktop';
  let compiled=0, unsupported=0, generatedBytes=0, compileMs=0, cacheHits=0;
  let retiredCompiledFrames=0, retiredInterpretedFrames=0;
  const live=new Map<WebAssembly.Memory,Map<number,Entry>>();
  function read(memory:WebAssembly.Memory,address:number) { return new Uint32Array(memory.buffer,address,2); }
  return {
    options:{
      defussEspDesktop:desktop,
      defussEspCompile(memory:WebAssembly.Memory, address:number, tick:Tick) {
        const desc=new Uint32Array(memory.buffer,address,48);
        let chips=live.get(memory);
        if(!chips){chips=new Map();live.set(memory,chips);}
        const key=desc[32], previous=chips.get(key);
        const first=new Uint32Array(memory.buffer,desc[7],CYCLES);
        const second=new Uint32Array(memory.buffer,desc[19],CYCLES);
        if(previous && first.every((v,i)=>structuralWord(v)===previous.signature[i])
            && second.every((v,i)=>structuralWord(v)===previous.signature[CYCLES+i])){
          cacheHits++;
          return previous.run;
        }
        const start=performance.now();
        const signature=new Uint32Array(2*CYCLES), segments:Segment[]=[];
        for(let i=0;i<CYCLES;i++){signature[i]=structuralWord(first[i]);signature[CYCLES+i]=structuralWord(second[i]);}
        const entries=desc[31]?predictEram(second,readEramControl(memory,eramAddresses(desc))):[];
        for(let offset=0;offset<CYCLES;offset+=SEGMENT){
          const entry=entries[offset/SEGMENT];
          const words=new Uint32Array(2*SEGMENT+4);
          words.set(signature.subarray(offset,offset+SEGMENT));
          words.set(signature.subarray(CYCLES+offset,CYCLES+offset+SEGMENT),SEGMENT);
          if(entry)words.set([+entry.activeNext,entry.activeNext?entry.start:0,+entry.activeCurrent,entry.activeCurrent?entry.commit:0],2*SEGMENT);
          const old=previous?.segments[offset/SEGMENT];
          if(old && words.every((word,i)=>word===old.signature[i])){segments.push(old);continue;}
          const result=compile(memory,desc,tick,offset,offset+SEGMENT,entry);
          if(result){compiled++;generatedBytes+=result.bytes;}
          segments.push({signature:words,run:result?.run??null});
        }
        const run=segments.some(s=>!s.run)?null:dispatch(segments.map(s=>s.run!));
        if(!run){
          unsupported++;
          if(desktop)throw new Error('Desktop ESP execution does not support a program with delayed jumps');
        }
        chips.set(key,{signature,run,segments});
        compileMs+=performance.now()-start;
        return run;
      },
      defussEspRelease(memory:WebAssembly.Memory,address:number) {
        const chips=live.get(memory);
        if(!chips || !chips.delete(address))return;
        if(!chips.size)live.delete(memory);
        const counts=read(memory,address);retiredCompiledFrames+=counts[0];retiredInterpretedFrames+=counts[1];
      },
    },
    get stats(){
      let compiledFrames=retiredCompiledFrames,interpretedFrames=retiredInterpretedFrames;
      for(const [memory,chips] of live)for(const address of chips.keys()){
        const counters=read(memory,address);compiledFrames+=counters[0];interpretedFrames+=counters[1];
      }
      return {compiled,unsupported,generatedBytes,compileMs,cacheHits,compiledFrames,interpretedFrames};
    },
  };
}
