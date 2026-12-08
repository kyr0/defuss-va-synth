import { expect, test } from 'bun:test';
import { analyze, flowOf, parseDecode } from '../re/jp8000/h8map.ts';

test('H8 flow classes: branches, calls, indirect jumps, returns and traps', () => {
  const ins=(op:string,args='')=>({address:0,length:2,op,args});
  expect(flowOf(ins('BRA','#0x000100'))).toEqual({next:false,target:0x100});
  expect(flowOf(ins('BEQ','#0x000100'))).toEqual({next:true,target:0x100});
  expect(flowOf(ins('JSR','@ER6'))).toEqual({next:true,call:true,indirect:true});
  expect(flowOf(ins('JMP','@ER0'))).toEqual({next:false,indirect:true});
  expect(flowOf(ins('RTE'))).toEqual({next:false});
  expect(flowOf(ins('TRAPA','2'))).toEqual({next:true,trap:2});
});

test('H8 analysis follows vectors statically and adds observed indirect targets', () => {
  const rom=new Uint8Array(0x1000);
  new DataView(rom.buffer).setUint32(0,0x200);       // reset vector
  const table=parseDecode([
    '000200\t2\tBSR #0x000300', '000202\t2\tJMP @ER0',
    '000204\t2\tRTS',                                   // reached only by the observed jump to the next address
    '000300\t2\tJSR @ER6', '000302\t2\tRTS',
    '000400\t2\tRTS',                                   // reached only through the observed indirect call
    '000500\t2\tNOP', '000502\t2\tRTS',                 // reached only as a return site: walked, no label
  ].join('\n'));
  const statically=analyze(rom,table);
  expect([...statically.functions].sort()).toEqual([0x200,0x300]);
  expect(statically.code.has(0x400)).toBe(false);
  const traced=analyze(rom,table,[
    {from:0x300,to:0x400,call:true}, {from:0x202,to:0x204,call:false}, {from:0x400,to:0x500,call:false},
    {from:0x200,to:0x300,call:true},                     // also found statically: one cross reference
  ]);
  expect(traced.xrefs.get(0x300)).toEqual([0x200]);
  expect(traced.functions.has(0x400)).toBe(true);
  expect(traced.labels.has(0x204)).toBe(true);
  expect(traced.code.has(0x502)).toBe(true);
  expect(traced.labels.has(0x500) || traced.functions.has(0x500)).toBe(false);
  expect(traced.xrefs.get(0x400)).toEqual([0x300]);
});
