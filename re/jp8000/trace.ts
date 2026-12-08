/**
 * Run the LT-8000 firmware in the probe engine (re/jp8000/probe-build.py) through a MIDI scenario and save what the
 * analysis needs: ROM coverage flags, control transfers, H8 RAM, and the ESP microcode of all four chips.
 * Usage: bun re/jp8000/trace.ts ROM PROBE_ENGINE_DIR OUTDIR [scenario]
 * scenario: midi (default: boot, all 128 programs, every controller, SysEx requests), panel (every switch and
 * fader of the front panel, with notes), boot:S,S,... (hold those switch codes from power-on, as the panel's
 * test, version and flash modes require, then the panel walk), or events: boot, idle windows, then one window
 * per MIDI message kind, controller, SysEx kind, switch and fader, each saved as OUTDIR/events/<n>-<name>.bin
 * (the edges of that window alone; events/index.json lists the windows in order), or explore: a seeded random
 * walk of switch presses, menu steps, fader moves and MIDI messages.
 * OUTDIR/trace.bin      one flag byte per ROM byte: 1 executed instruction start, 8 read, 16 IRQ entry,
 *                       32 read outside the executing instruction (data, also of code bytes)
 * OUTDIR/edges.bin      uint32 triples (from, to, count << 1 | 1 if SP dropped by 4 = call) for every executed
 *                       successor pair
 * OUTDIR/sram.bin       0x200000-0x23ffff at the end; OUTDIR/onchip.bin 0xfffd10-0xffffff
 * OUTDIR/esp/<tag>.bin  4 chips x 2 cores x 384 little-endian uint32 program words at each checkpoint
 *
 * VERIFIED: the ESP JIT descriptor already exposes each core's program memory to the host, so the dump needs no
 * engine export; the C++ dump() would write into the Emscripten file system instead.
 * VERIFIED: clearing the probe's edge map after each window (va_re_edges_clear) gives each event's edges alone in
 * one 12 s run; a separate boot per event would repeat the 2 s boot 245 times.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createEspJit } from '../../src/jit/esp.ts';

const RATE=88200, STEPS=384;
type Engine = {
  HEAPU8:Uint8Array; _malloc(n:number):number; _free(p:number):void;
  _gmr_create(model:number,rate:number):number; _gmr_load_rom(h:number,p:number,n:number):number; _gmr_is_valid(h:number):number;
  _gmr_process(h:number,input:number,output:number,count:number,midi:number,size:number,midiOut:number,cap:number,sizeOut:number):number;
  _va_re_trace_ptr():number; _va_re_h8_memory():number; _va_re_edges_dump(out:number,cap:number):number; _va_re_edges_clear():void;
  _va_re_press(code:number,down:number):void; _va_re_fader(fader:number,value:number):void;
};
// Switch codes of jeLib::devices::SwitchType (je8086devices.h) and the fader indices that reach a control.
export const SWITCHES=[64,65,66,67,72,73,74,75,80,81,82,83,84,88,89,90,91,92,128,129,130,131,132,133,134,136,137,
  138,139,140,141,142,160,161,162,168,169,170,176,177,178,185,186];
export const FADERS=[0,8,9,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,44,46,48,49,50,
  51,52,53,54,55,56,57,58,59,60,61,62,63];

export async function openProbe(rom:Uint8Array, engineDir:string) {
  const jit=createEspJit('cycle');
  const chips=new Map<number,{memory:WebAssembly.Memory,desc:Uint32Array}>();
  const options={...jit.options, defussEspCompile(memory:WebAssembly.Memory,address:number,tick:never){
    const desc=new Uint32Array(memory.buffer,address,50);
    if(!chips.has(desc[32]!))chips.set(desc[32]!,{memory,desc:desc.slice()});
    return jit.options.defussEspCompile(memory,address,tick);
  }};
  const factory=(await import(pathToFileURL(join(engineDir,'je8086_engine.mjs')).href)).default;
  const mod:Engine=await factory({wasmBinary:readFileSync(join(engineDir,'je8086_engine.wasm')),noInitialRun:true,print(){},printErr(){},...options});
  const handle=mod._gmr_create(4,RATE);
  const at=mod._malloc(rom.length);mod.HEAPU8.set(rom,at);
  if(mod._gmr_load_rom(handle,at,rom.length)!==0||!mod._gmr_is_valid(handle))throw new Error('Boot failed');
  mod._free(at);
  const MIDI_CAPACITY=1<<16, midiAt=mod._malloc(MIDI_CAPACITY), pcmAt=mod._malloc(2048*8);
  const OUT_CAPACITY=1<<16, outAt=mod._malloc(OUT_CAPACITY), outSizeAt=mod._malloc(4);
  let pending=0, frames=0, sent:number[]=[];
  return {
    get frames(){return frames;},
    press(code:number,down:boolean){mod._va_re_press(code,down?1:0);},
    fader(index:number,value:number){mod._va_re_fader(index,value);},
    midi(bytes:number[]){
      if(pending+bytes.length>MIDI_CAPACITY)throw new RangeError('MIDI queue full: render before sending more');
      mod.HEAPU8.set(bytes,midiAt+pending);pending+=bytes.length;
    },
    render(count:number){
      for(let done=0;done<count;){
        const n=Math.min(2048,count-done);
        new DataView(mod.HEAPU8.buffer).setUint32(outSizeAt,0,true);
        if(mod._gmr_process(handle,0,pcmAt,n,midiAt,pending,outAt,OUT_CAPACITY,outSizeAt)!==0)throw new Error('Render failed');
        const out=new DataView(mod.HEAPU8.buffer).getUint32(outSizeAt,true);
        for(let k=0;k<out;k++)sent.push(mod.HEAPU8[outAt+k]!);
        if(sent.length>1<<20)sent=sent.slice(-(1<<19));
        pending=0;done+=n;frames+=n;
      }
    },
    seconds(s:number){this.render(Math.round(s*RATE));},
    /** Program words of the four chips (ascending object address = asic0..asic3), both cores. */
    esp():Uint32Array{
      const keys=[...chips.keys()].sort((a,b)=>a-b);
      if(keys.length!==4)throw new Error(`Expected four ESP chips, saw ${keys.length}`);
      // MultiAsic declares asic0 (ESP<17>), asic1 and asic2 (ESP<0>), asic3 (ESP<19>); descriptor word 31 is that size.
      const sizes=keys.map(k=>chips.get(k)!.desc[31]);
      if(sizes.join()!=='17,0,0,19')throw new Error(`Unexpected ESP chip order by ERAM size: ${sizes.join()}`);
      const out=new Uint32Array(4*2*STEPS);
      keys.forEach((k,i)=>{const {memory,desc}=chips.get(k)!;
        out.set(new Uint32Array(memory.buffer,desc[7],STEPS),(2*i)*STEPS);
        out.set(new Uint32Array(memory.buffer,desc[19],STEPS),(2*i+1)*STEPS);});
      return out;
    },
    h8(from:number,length:number){return mod.HEAPU8.slice(mod._va_re_h8_memory()+from,mod._va_re_h8_memory()+from+length);},
    /** Writes bytes into the H8's memory from `from` on (RAM; a check that stands in for an interrupt the core cannot deliver). */
    poke(from:number,bytes:number[]){mod.HEAPU8.set(bytes,mod._va_re_h8_memory()+from);},
    trace(){return mod.HEAPU8.slice(mod._va_re_trace_ptr(),mod._va_re_trace_ptr()+0x80000);},
    edges(){
      let cap=1<<16;
      for(;;){const p=mod._malloc(12*cap);const n=mod._va_re_edges_dump(p,cap);
        const out=new Uint32Array(mod.HEAPU8.buffer.slice(p,p+12*Math.min(n,cap)));mod._free(p);
        if(n<=cap)return out; cap=n;}
    },
    clearEdges(){mod._va_re_edges_clear();},
    /** MIDI bytes sent since the last call, at most the newest MiB (the emulator adds F0 7D display messages). */
    midiOut(){const out=sent;sent=[];return out;},
  };
}

const WINDOW=0.25;
const rq1=(a:number[],s:number[])=>{const body=[...a,...s];const sum=(128-body.reduce((x,y)=>x+y,0)%128)%128;return [0xf0,0x41,0x10,0x00,0x06,0x11,...body,sum,0xf7];};
const dt1=(a:number[],d:number[])=>{const body=[...a,...d];const sum=(128-body.reduce((x,y)=>x+y,0)%128)%128;return [0xf0,0x41,0x10,0x00,0x06,0x12,...body,sum,0xf7];};

/** One window per stimulus, each with the edges of that window alone: the code an event runs beyond idle. */
function events(synth:Awaited<ReturnType<typeof openProbe>>, dir:string, log:(m:string)=>void){
  mkdirSync(dir,{recursive:true});
  const names:string[]=[];
  const save=(name:string)=>{names.push(name);writeFileSync(join(dir,`${String(names.length-1).padStart(3,'0')}-${name}.bin`),synth.edges());synth.clearEdges();};
  const window=(name:string,act:()=>void)=>{act();synth.seconds(WINDOW);save(name);};
  save('boot');
  for(let k=0;k<4;k++)window(`idle-${k}`,()=>{});
  window('note-on',()=>synth.midi([0x90,60,100]));
  window('note-off',()=>synth.midi([0x80,60,0]));
  window('note-on-velocity-1',()=>synth.midi([0x90,62,1]));
  window('note-on-velocity-0',()=>synth.midi([0x90,62,0]));
  window('note-chord',()=>synth.midi([60,64,67,71,74,77,81,84].flatMap(n=>[0x90,n,90])));
  window('note-voice-steal',()=>synth.midi([36,38,40].flatMap(n=>[0x90,n,90])));
  window('note-all-off',()=>synth.midi([36,38,40,60,64,67,71,74,77,81,84].flatMap(n=>[0x80,n,0])));
  window('note-other-channel',()=>synth.midi([0x95,60,100,0x85,60,0]));
  window('program-change',()=>synth.midi([0xc0,5]));
  synth.seconds(1.4);
  window('program-change-same',()=>synth.midi([0xc0,5]));
  synth.seconds(1.4);
  synth.midi([0x90,60,100]);synth.seconds(0.1);synth.clearEdges();
  window('bend',()=>synth.midi([0xe0,0x7f,0x7f,0xe0,0,0x40]));
  window('pressure-channel',()=>synth.midi([0xd0,100,0xd0,0]));
  window('pressure-poly',()=>synth.midi([0xa0,60,100]));
  for(let cc=0;cc<120;cc++)window(`cc-${cc}`,()=>synth.midi([0xb0,cc,100]));
  synth.midi([0x80,60,0]);synth.seconds(0.1);synth.clearEdges();
  for(const cc of [120,121,122,123,124,125,126,127])window(`mode-${cc}`,()=>synth.midi([0xb0,cc,cc===122?127:0]));
  window('realtime-clock',()=>synth.midi(Array(24).fill(0xf8)));
  window('realtime-start-stop',()=>synth.midi([0xfa,0xf8,0xf8,0xfc]));
  window('realtime-active-sensing',()=>synth.midi([0xfe]));
  window('sysex-identity-request',()=>synth.midi([0xf0,0x7e,0x7f,0x06,0x01,0xf7]));
  window('sysex-other-maker',()=>synth.midi([0xf0,0x43,0x10,0x4c,0x00,0x00,0x7e,0x00,0xf7]));
  window('sysex-bad-checksum',()=>synth.midi([0xf0,0x41,0x10,0x00,0x06,0x12,0x01,0x00,0x40,0x36,0x10,0x00,0xf7]));
  window('sysex-dt1-patch-parameter',()=>synth.midi(dt1([0x01,0x00,0x40,0x36],[0x10])));
  window('sysex-dt1-system-parameter',()=>synth.midi(dt1([0x00,0x00,0x00,0x00],[0x00])));
  window('sysex-rq1-patch',()=>synth.midi(rq1([0x01,0x00,0x40,0x00],[0,0,1,0])));
  window('sysex-rq1-system',()=>synth.midi(rq1([0x00,0x00,0x00,0x00],[0,0,0,0x10])));
  log('midi events');
  for(const code of SWITCHES)window(`switch-${code}`,()=>{synth.press(code,true);synth.seconds(0.06);synth.press(code,false);});
  // Leave any menu a switch entered, so the faders act on the patch.
  for(let k=0;k<3;k++){synth.press(67,true);synth.seconds(0.06);synth.press(67,false);synth.seconds(0.1);}
  synth.clearEdges();
  for(const f of FADERS)window(`fader-${f}`,()=>{synth.fader(f,1023);synth.seconds(0.06);synth.fader(f,0);});
  log('panel events');
  writeFileSync(join(dir,'index.json'),JSON.stringify(names));
}

/** A seeded random walk over switches, menus, faders and MIDI, to reach code no fixed scenario runs. */
function explore(synth:Awaited<ReturnType<typeof openProbe>>, log:(m:string)=>void, steps=3000, seed=8000){
  let s=seed>>>0;
  const rand=()=>{s=(s+0x6d2b79f5)>>>0;let x=s;x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);return ((x^(x>>>14))>>>0)/4294967296;};
  const pick=(a:number[])=>a[Math.floor(rand()*a.length)]!;
  const press=(code:number)=>{synth.press(code,true);synth.seconds(0.05);synth.press(code,false);synth.seconds(0.05);};
  for(let k=0;k<steps;k++){
    const r=rand();
    if(r<0.35)press(pick(SWITCHES));
    else if(r<0.5){const code=rand()<0.5?80:88;for(let j=0;j<3;j++)press(code);}
    else if(r<0.58)press(67);
    else if(r<0.68){synth.fader(pick(FADERS),Math.floor(rand()*1024));synth.seconds(0.05);}
    else if(r<0.8){const n=36+Math.floor(rand()*48);synth.midi([0x90,n,1+Math.floor(rand()*126)]);synth.seconds(0.1);synth.midi([0x80,n,0]);synth.seconds(0.02);}
    else if(r<0.84){synth.midi([0xc0,Math.floor(rand()*128)]);synth.seconds(0.3);}
    else if(r<0.9){synth.midi([0xb0,Math.floor(rand()*120),Math.floor(rand()*128)]);synth.seconds(0.03);}
    else if(r<0.95){synth.midi(dt1([0x01,0x00,0x40,Math.floor(rand()*0x70)],[Math.floor(rand()*128)]));synth.seconds(0.05);}
    else{synth.midi([0xfa,...Array(48).fill(0xf8),0xfc]);synth.seconds(0.1);}
    if(k%500===499)log(`explore step=${k+1}`);
  }
}

if(import.meta.main){
  const [romPath,engineDir,outDir,scenario='midi']=process.argv.slice(2);
  if(!romPath||!engineDir||!outDir)throw new Error('Usage: trace.ts ROM PROBE_ENGINE_DIR OUTDIR [midi|panel|boot:S,S|events|explore]');
  const out=resolve(outDir), espDir=join(out,'esp');
  mkdirSync(espDir,{recursive:true});
  const t0=performance.now();
  const synth=await openProbe(new Uint8Array(readFileSync(romPath)),engineDir);
  const log=(m:string)=>console.log(`${new Date().toISOString()} info ${m} frame=${synth.frames} wallMs=${Math.round(performance.now()-t0)}`);
  const snap=(tag:string)=>writeFileSync(join(espDir,`${tag}.bin`),synth.esp());
  const bootKeys=scenario.startsWith('boot:')?scenario.slice(5).split(',').map(Number):[];
  for(const k of bootKeys)synth.press(k,true);
  synth.seconds(bootKeys.length?4:2); log('booted'); snap('boot');
  for(const k of bootKeys)synth.press(k,false);
  if(scenario==='events')events(synth,join(out,'events'),log);
  else if(scenario==='explore')explore(synth,log);
  else if(scenario!=='midi'){
    // Each switch alone, then with value up/down and a note, then every fader through its range.
    for(const code of SWITCHES){
      synth.press(code,true);synth.seconds(0.08);synth.press(code,false);synth.seconds(0.08);
      for(const step of [80,88,80]){synth.press(step,true);synth.seconds(0.05);synth.press(step,false);synth.seconds(0.05);}
      synth.midi([0x90,60,100]);synth.seconds(0.1);synth.midi([0x80,60,0]);synth.seconds(0.05);
    }
    log('switches');
    for(const f of FADERS){for(const v of [0,1023,300,512]){synth.fader(f,v);synth.seconds(0.03);}}
    synth.midi([0x90,48,100,0x90,55,100]);synth.seconds(0.5);synth.midi([0x80,48,0,0x80,55,0]);synth.seconds(0.3);
    log('faders');
  }
  if(scenario==='midi'){
  // Every program: change, settle, chord with velocity and controller movement, release.
  for(let p=0;p<128;p++){
    synth.midi([0xc0,p]); synth.seconds(1.4);
    synth.midi([0x90,48,100,0x90,60,64,0x90,64,127,0x90,67,20]); synth.seconds(0.3);
    snap(`program-${String(p).padStart(3,'0')}`);
    synth.midi([0xb0,1,127,0xe0,0x7f,0x7f,0xd0,100]); synth.seconds(0.2);
    synth.midi([0xb0,1,0,0xe0,0,0x40,0xd0,0,0x80,48,0,0x80,60,0,0x80,64,64,0x80,67,0]); synth.seconds(0.3);
  }
  log('programs');
  // Every controller number at three values over a held note, then channel-mode messages.
  synth.midi([0xc0,0]); synth.seconds(1.4); synth.midi([0x90,60,100]);
  for(let cc=0;cc<120;cc++){for(const v of [0,127,64]){synth.midi([0xb0,cc,v]);synth.seconds(0.02);}}
  for(const m of [[0xb0,123,0],[0xb0,121,0],[0xb0,126,0],[0xb0,127,0],[0xb0,124,0],[0xb0,125,0],[0xb0,122,0],[0xb0,122,127]]){synth.midi(m);synth.seconds(0.05);}
  log('controllers');
  // Original vendor RQ1 data requests (model 0x00 0x06) for system, temporary performance and the first user patch areas.
  for(const a of [[0,0,0,0],[1,0,0,0],[1,0,0x40,0],[1,0,0x40,0x30],[3,0,0,0],[2,0,0,0]]){synth.midi(rq1(a,[0,0,1,0]));synth.seconds(0.5);}
  log('sysex');
  }
  snap('final');
  writeFileSync(join(out,'trace.bin'),synth.trace());
  writeFileSync(join(out,'edges.bin'),synth.edges());
  writeFileSync(join(out,'sram.bin'),synth.h8(0x200000,0x40000));
  writeFileSync(join(out,'onchip.bin'),synth.h8(0xfffd10,0x2f0));
  log('done');
}
