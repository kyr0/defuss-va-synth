import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createEspJit } from '../../src/jit/esp.ts';

const path=process.argv[2];
assert.ok(path,'Pass the compiled oracle.mjs path.');
const {default: factory}=await import(pathToFileURL(resolve(path)));
const jit=createEspJit();
const candidate=await factory({...jit.options}),reference=await factory();
const a=candidate._chip_open(),b=reference._chip_open();
let seed=0x9ca781ab;
function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0;}
function word(op,mem,coef,shift=0,eram=0){return (eram<<23)|(op<<16)|(mem<<10)|(shift<<8)|coef;}
function write(core,pc,value){candidate._chip_program(a,core,pc,value);reference._chip_program(b,core,pc,value);}
let elapsed=0, compared=0;
try {
  for(let i=0;i<256;i++){const value=random()|0;candidate._chip_set(a,i,value);reference._chip_set(b,i,value);}
  // Includes all arithmetic op families, skip-field predicates, both accumulator pipelines, external and shared RAM.
  const ops=[0,4,8,12,16,20,24,28,32,36,48,52,56,60,64,68,72,76,80,88,92,96,100,104,108,112,116,120,124];
  for(let core=0;core<2;core++)for(let pc=0;pc<384;pc++){
    const op=ops[random()%ops.length];let mem=random()%256;
    if(op===0x34)mem=[0xa0,0xa1,0xa4,0xa8,0xaf,0xc4,0xd6,0xe7,0xfa,0xdb,0xcc,0xed,0xfe,0xdf][pc%14];
    let ctrl=0;
    if(core && pc<360){const stage=pc%18;ctrl=stage===0?[0x08,0x10,0x18][Math.floor(pc/18)%3]:stage<=4?random()%32:0;}
    write(core,pc,pc%31===0 && !ctrl?0:word(op,mem,random()%256,random()%4,ctrl));
  }
  function compare(frames){
    for(let i=0;i<frames;i++){
      const start=performance.now();candidate._chip_frame(a,1);elapsed+=performance.now()-start;
      reference._chip_frame(b,0);
      assert.equal(candidate._chip_hash(a),reference._chip_hash(b),`Chip state after sample ${compared}`);
      compared++;
    }
  }
  // Cycle timing compiles after 32 quiet interpreted frames (ESP::cycleCompileDelay).
  const settle=36;
  compare(settle);
  const before=jit.stats.compiled;
  write(0,20,word(0x20,0x13,250,1));compare(settle);
  const changed=jit.stats.compiled;assert.ok(changed>before);
  // A coefficient compiled as a constant recompiles once on its first edit; the word then reads it live.
  write(0,20,word(0x20,0x13,1,1));compare(settle);
  assert.equal(jit.stats.compiled,changed+1,'First coefficient edit recompiles');
  write(0,20,word(0x20,0x13,2,1));compare(settle);
  assert.equal(jit.stats.compiled,changed+1,'Edited coefficients remain live');
  write(0,20,word(0x34,0xc3,7));compare(settle);
  assert.ok(jit.stats.unsupported>0,'Control-flow block ran the cycle-accurate interpreter');
  write(0,20,word(0x20,0x13,250,1));compare(settle);
  function uc(address,value) {
    candidate._chip_uc(a,address,value);reference._chip_uc(b,address,value);
  }
  function upload(mode,pc,packed){
    uc(0x2003,mode);
    for(let i=0;i<4;i++)uc(pc*4+i,(packed>>>(8*i))&255);
  }
  const structural=jit.stats.compiled;
  upload(0x54,22,word(0x34,0xd6,77,2));compare(settle);
  assert.ok(jit.stats.compiled>structural);
  upload(0x55,22,0x126e);compare(settle); // packed pair of coefficients and shifts
  upload(0x56,22,0x10821040);compare(settle); // five ERAM controls in one bus transaction
  candidate._chip_byte(a,22*4+2,0x18);reference._chip_byte(b,22*4+2,0x18);compare(settle);
  candidate._chip_reset(a);reference._chip_reset(b);compare(settle);
  assert.ok(jit.stats.compiledFrames>0);

} finally {candidate._chip_close(a);reference._chip_close(b);}

const desktop=createEspJit('desktop'),device=await factory({...desktop.options});
const chip=device._chip_open();
const outputs=[];
function bus(mode,pc,value) {
  device._chip_uc(chip,0x2003,mode);
  for(let i=0;i<4;i++)device._chip_uc(chip,4*pc+i,(value>>>(8*i))&255);
}
function expectFrames(values) {
  for(const expected of values){
    device._chip_frame(chip,1);
    const result=device._chip_result(chip);
    assert.equal(result,expected,`Native desktop update at sample ${outputs.length}`);
    outputs.push(result);
  }
}
try {
  bus(0x54,0,word(0x04,4,64)); // A = 0x400000 * 64 / 128
  bus(0x54,3,word(0x38,0x20,0)); // Save delayed A to GRAM.
  expectFrames([0,0,0x200000]);
  bus(0x54,0,word(0x04,2,64)); // New operand becomes active on the third callback.
  expectFrames([0x200000,0x200000,512]);
  bus(0x55,0,32); // A live gain change takes effect on the next sample.
  expectFrames([256]);
  assert.equal(desktop.stats.interpretedFrames,0);
  assert.ok(desktop.stats.compiledFrames>0);
} finally { device._chip_close(chip); }
console.log(JSON.stringify({compared,elapsedMs:elapsed,...jit.stats,desktopOutputs:outputs}));
