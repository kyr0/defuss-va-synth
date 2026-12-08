import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { identifyFirmware, openDevice } from '../src/device.ts';
import { createEspJit, eramCycle } from '../src/jit/esp.ts';

test('firmware validation rejects unknown revisions, sizes and mismatched configuration before boot', async () => {
  const blank=new Uint8Array(524288);
  await expect(identifyFirmware(blank)).rejects.toThrow('Unrecognized firmware');
  await expect(identifyFirmware(blank.subarray(1))).rejects.toThrow('512 KiB');
  await expect(openDevice('nord2x',blank,48000,new URL('../engines/',import.meta.url))).rejects.toThrow('qualified');
  await expect(openDevice('virus-b',blank,0,new URL('./',import.meta.url))).rejects.toThrow('rate');
  await expect(openDevice('jp8000',blank,48000,new URL('../engines/',import.meta.url))).rejects.toThrow('allowUnverifiedFirmware');
});

test('generated chip functions track upstream state on a ROM-free program and a structural rewrite', async () => {
  const asset=new URL('./esp/chip/oracle.mjs',import.meta.url);
  const {default:factory}=await import(asset.href);
  const wasmBinary=await readFile(new URL('oracle.wasm',asset));
  const jit=createEspJit();
  const a=await factory({wasmBinary,...jit.options}), b=await factory({wasmBinary});
  const chip=a._chip_open(), ref=b._chip_open();
  try {
    let n=113;
    for(let i=0;i<256;i++){
      n=(Math.imul(n,1664525)+1013904223)|0;
      a._chip_set(chip,i,n);b._chip_set(ref,i,n);
    }
    for(let i=0;i<384;i++){
      const word=(0x20<<16)|((i%256)<<10)|(i%256);
      a._chip_program(chip,0,i,word);b._chip_program(ref,0,i,word);
    }
    // Cycle timing compiles a rewritten program after 32 quiet interpreted frames (ESP::cycleCompileDelay).
    for(let frame=0;frame<80;frame++){
      if(frame===40){a._chip_program(chip,0,9,0x405143);b._chip_program(ref,0,9,0x405143);}
      a._chip_frame(chip,1);b._chip_frame(ref,0);
      expect(a._chip_hash(chip)).toBe(b._chip_hash(ref));
    }
    expect(jit.stats.compiled).toBeGreaterThan(0);
    expect(jit.stats.compiledFrames).toBeGreaterThan(0);
  } finally {a._chip_close(chip);b._chip_close(ref);}
});

test('ERAM transactions scheduled at compile time track the chip across segment, frame and rewrite boundaries', async () => {
  const asset=new URL('./esp/chip/oracle.mjs',import.meta.url);
  const {default:factory}=await import(asset.href);
  const wasmBinary=await readFile(new URL('oracle.wasm',asset));
  const jit=createEspJit();
  const a=await factory({wasmBinary,...jit.options}), b=await factory({wasmBinary});
  const chip=a._chip_open(), ref=b._chip_open();
  const word=(op:number,mem:number,coef:number,eram=0)=>((eram<<23)|(op<<16)|(mem<<10)|coef)>>>0;
  const program=(core:number,pc:number,value:number)=>{a._chip_program(chip,core,pc,value);b._chip_program(ref,core,pc,value);};
  try {
    let n=7;
    const next=()=>(n=(Math.imul(n,1103515245)+12345)>>>0);
    for(let i=0;i<256;i++){const v=next()|0;a._chip_set(chip,i,v);b._chip_set(ref,i,v);}
    // Reads, writes and variable-offset reads start next to segment edges (96, 192) and one stays pending past the frame end.
    const starts=new Map([[0,0x08],[40,0x10],[92,0x18],[189,0x10],[300,0x08],[381,0x18]]);
    for(let pc=0;pc<384;pc++){
      const begin=[...starts.keys()].find(s=>pc>=s && pc-s<=4);
      const ctrl=begin===undefined?0:pc===begin?starts.get(begin)!:next()%32;
      // Core 1 feeds the write latch (0xcb), the variable offset (0xc7), reads the read latch (0xcc) and multiplies.
      program(1,pc,pc%4===3?word(0x04,next()%256,next()%256,ctrl):word(0x34,[0xcb,0xc7,0xcc][pc%4]!,next()%256,ctrl));
      program(0,pc,word([0x00,0x04,0x08,0x20][pc%4]!,next()%256,next()%256));
    }
    for(let frame=0;frame<130;frame++){
      // Structural rewrites recompile from the live state after 32 interpreted quiet frames.
      if(frame===40) program(1,92,word(0x34,0xcb,17,0));
      if(frame===80) program(1,92,word(0x34,0xcb,17,0x18));
      // A pending commit that no schedule predicts takes the guarded generic path until it drains.
      if(frame===120){a._chip_eram(chip,150,0x10,0x123);b._chip_eram(ref,150,0x10,0x123);}
      a._chip_frame(chip,1);b._chip_frame(ref,0);
      expect(a._chip_hash(chip)).toBe(b._chip_hash(ref));
    }
    expect(jit.stats.compiled).toBeGreaterThan(0);
    expect(jit.stats.compiledFrames).toBeGreaterThan(0);
  } finally {a._chip_close(chip);b._chip_close(ref);}
});

test('eramCycle follows the transaction pipeline of ERAM::tickCycle', () => {
  const s={activeNext:false,start:0,activeCurrent:false,commit:0};
  const events=[0x10,3,5,7,9,0,0,0,0,0,0].map((ctrl,pc)=>eramCycle(s,ctrl,pc+20));
  expect(events[0]).toEqual({start:true,add:0,commit:false,latch:false});
  expect(events.slice(1,5).map(e=>e.add)).toEqual([3,5<<5,7<<10,9<<15]);
  expect(events[5]!.latch).toBe(true);
  expect(s).toEqual({activeNext:false,start:20,activeCurrent:false,commit:30});
  expect(events[10]!.commit).toBe(true);
});
