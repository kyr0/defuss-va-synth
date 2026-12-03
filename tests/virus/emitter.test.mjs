import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function machine() {
  const wasmMemory = new WebAssembly.Memory({initial:1});
  const heap = new DataView(wasmMemory.buffer);
  const bytes = new Uint8Array(heap.buffer);
  let library;
  const table = [null];
  runInNewContext(readFileSync(new URL('../../vendor/gearmulator/source/wasmApi/virus-jit.js', import.meta.url), 'utf8'), {
    wasmMemory, WebAssembly, Uint8Array, performance, virusTranslations:new Map(), virusMetrics:{bytes:0,compileMs:0},
    addToLibrary(value) { library = value; },
    addFunction(fn) { return table.push(fn)-1; }
  });
  const slots = {pc:200,r:32,n:64,x:0,y:8,a:16,b:24};
  const compile = op => table[library.va_virus_compile(op, ...Object.values(slots))];
  const address = id => id >= 16 ? (id < 24 ? slots.r : slots.n) + 4*(id & 7)
    : id < 8 ? (id < 6 ? slots.x : slots.y) + 3*(id & 1)
    : (id & 1 ? slots.b : slots.a) + (id < 10 ? 0 : id < 12 ? 6 : 3);
  const read = id => id === 10 || id === 11
    ? heap.getInt8(address(id)) & 0xffffff : heap.getUint32(address(id), true) & 0xffffff;
  return {heap, bytes, slots, compile, address, read};
}

test('specialized MOVE rewrites precisely the destination bytes', () => {
  const {heap,bytes,compile,address,read} = machine();
  const ids = Array.from({length:28},(_,i)=>i+4).filter(i=>i!==14 && i!==15);
  for (const src of ids) for (const dst of ids) {
    for(let i=0; i<128; ++i) bytes[i] = (src*57 + dst*71 + i*169) & 255;
    const saved = bytes.slice(0,128);
    const expected = read(src), off = address(dst);
    const width = dst >= 16 ? 4 : dst===10||dst===11 ? 1 : 3;
    for(let i=0;i<width;i++) saved[off+i] = expected >>> (8*i) & 255;
    compile(0x200000 | src << 13 | dst << 8)(0,0x32000);
    assert.deepEqual(bytes.subarray(0,128), saved, `r${src} -> r${dst}`);
  }
  for(const dst of ids) for(const immediate of [0,1,63,64,127,128,255]) {
    const value = dst < 8 ? immediate << 16 : immediate;
    compile(0x200000 | dst <<16 | immediate <<8)(0,0x32000);
    assert.equal(dst === 10 || dst === 11 ? heap.getUint8(address(dst)) : read(dst),value);
  }
  assert.equal(compile(0x20_1f_00), null);
});

test('all BRA displacements and short JMP boundaries', () => {
  const {heap, slots,compile} = machine();
  for(let disp=-256;disp<=255;disp++) {
    compile(0x050c00 | ((disp & 0x1e0) << 1) | (disp & 31))(0,0x31000);
    assert.equal(heap.getUint32(slots.pc,true),0x31000+disp);
  }
  for(const target of [0,1,0x7ff,0xffe,0xfff]) {
    compile(0x0c0000 | target)(0,0x31000);
    assert.equal(heap.getUint32(slots.pc,true),target);
  }
});

test('fractional MPY and MAC match signed BigInt reference including extrema', () => {
  const {heap, slots,compile}=machine();
  const pairs=[[0,0],[2,2],[1,0],[3,2],[0,3],[2,0],[1,2],[3,1]];
  const rows=[
    [[0x800000,0x7fffff,0xffffff,0],(1n<<55n)-1n,-(1n<<55n)],
    [[0x7fffff,0x800000,0x7fffff,0x800000],-1n,0n],
    [[0x123456,0xfedcba,0xabcdef,0x7ff001],1234567890123n,-987654321078n]
  ];
  for (const [data,accA,accB] of rows) {
    const pack = (lo,hi) => BigInt(data[lo]) | BigInt(data[hi]) << 24n;
    heap.setBigUint64(slots.x, pack(0,1),true); heap.setBigUint64(slots.y, pack(2,3),true);
    heap.setBigUint64(slots.a,BigInt.asUintN(56,accA),true);
    heap.setBigUint64(slots.b,BigInt.asUintN(56,accB),true);
    for(let q=0;q<8;q++) for(let ab=0;ab<2;ab++) for(let neg=0;neg<2;neg++) for(let mac=0;mac<2;mac++) {
      const [a,b]=pairs[q].map(i=>BigInt.asIntN(24,BigInt(data[i])));
      const expected=(neg?-2n:2n)*a*b+(mac?(ab?accB:accA):0n);
      const fn = compile(0x200080 | q<<4 | ab<<3 | neg<<2 | mac<<1);
      assert.equal(fn(0,0x31000),expected);
    }
  }
});
