import { expect, test } from 'bun:test';
import { createDspJit } from '../../src/jit/dsp563.ts';

// A synthetic DSP56300 register file and X/P memory laid out like the descriptor the engine passes
// (wasm-jit.inc, wasmCompileBlock). Firmware renders cover the instruction semantics (tests/firmware.test.ts);
// these tests reach the entry guards a firmware run cannot steer.
const at = { x: 0, y: 8, a: 16, b: 24, r: 32, n: 64, m: 96, mMask: 128, mModulo: 160, sr: 192, pc: 196, ccrAb: 200,
  ccrAlu: 208, ccrDirty: 216, sp: 220, sc: 224, ss: 256, la: 384, lc: 388, desc: 400, memX: 0x1000, memY: 0x2000, memP: 0x3000 };
const SIZE = 0x400, BRIDGE = 0x200, SR_SC = 0x2000;
const MODES = 0x400 | 0x800 | SR_SC | 0x4000 | 0x20000 | 0x100000 | 0x200000, SR_LF = 0x8000;
const MASK56 = (1n << 56n) - 1n;
// Program at P:$100, a loop of one block:  mac x0,y0,a x:(r0)+,x0 / add x0,a / bra *-2
const PROGRAM = [0x44d8d2, 0x200040, 0x050fde];
// Classes the engine's va_dsp_classify returned for these words on the supported Virus B firmware.
const CLASSES = new Map([[0x44d8d2, 0x201], [0x200040, 0x002], [0x050fde, 0x10006]]);

function machine() {
  const memory = new WebAssembly.Memory({ initial: 1 }), view = new DataView(memory.buffer);
  const desc = [at.x, at.y, at.a, at.b, at.r, at.n, at.m, at.mMask, at.mModulo, at.sr, at.pc, at.ccrAb, at.ccrAlu,
    at.ccrDirty, at.memX, at.memY, at.memP, BRIDGE, SIZE, SIZE, MODES, at.sp, at.sc, at.ss, at.la, at.lc, SR_LF, 1];
  desc.forEach((v, i) => view.setUint32(at.desc + 4 * i, v, true));
  PROGRAM.forEach((op, i) => view.setUint32(at.memP + 4 * (0x100 + i), op, true));
  for (let i = 0; i < 64; i++) view.setUint32(at.memX + 4 * (0x10 + i), (0x123457 * (i + 3)) & 0xffffff, true);
  const u32 = (o: number, v?: number) => v === undefined ? view.getUint32(o, true) : view.setUint32(o, v, true);
  const setM = (i: number, m: number) => {
    // set_m: linear for $xxFFFF, else modulo m+1 with the next power-of-two mask
    const linear = (m & 0xffff) === 0xffff;
    u32(at.m + 4 * i, m); u32(at.mMask + 4 * i, linear ? 0xffffff : (1 << Math.ceil(Math.log2(m + 1))) - 1); u32(at.mModulo + 4 * i, linear ? 0 : m + 1);
  };
  for (let i = 0; i < 8; i++) setM(i, 0xffffff);
  u32(at.pc, 0x100);
  view.setBigUint64(at.y, 0x400000n, true); // y0 = 0.5
  const jit = createDspJit();
  const compile = () => jit.options.defussDspCompile(memory, at.desc, u32(at.pc), op => CLASSES.get(op) ?? 0xffff) as (budget: number) => number;
  return { view, u32, setM, compile, jit };
}

/** The interpreter's semantics for the loop body (alu_mpy with accumulate, exec_parallel latch, alu_add). */
function reference(view: DataView, r0: number, iterations: number, next: (r: number) => number) {
  const sext24 = (v: bigint) => BigInt.asIntN(24, v), sext56 = (v: bigint) => BigInt.asIntN(56, v);
  let a = view.getBigUint64(at.a, true), x0 = view.getBigUint64(at.x, true) & 0xffffffn;
  const y0 = view.getBigUint64(at.y, true) & 0xffffffn;
  for (let i = 0; i < iterations; i++) {
    a = (sext56(a) + sext24(x0) * sext24(y0) * 2n) & MASK56; // the ALU reads x0 before the move loads it
    x0 = BigInt(view.getUint32(at.memX + 4 * r0, true)); r0 = next(r0);
    a = (a + ((sext24(x0) << 24n) & MASK56)) & MASK56;
  }
  return { a, x0, r0 };
}

test('a region runs whole blocks within its budget and matches the interpreter arithmetic', () => {
  const { view, u32, compile, jit } = machine();
  u32(at.r, 0x10);
  const expected = reference(view, 0x10, 10, r => r + 1);
  const run = compile();
  expect(jit.stats.compiled).toBe(1);
  expect(run(31)).toBe(30); // ten 3-instruction iterations; the 11th block does not fit
  expect(u32(at.pc)).toBe(0x100);
  expect(u32(at.r)).toBe(expected.r0);
  expect(view.getBigUint64(at.a, true)).toBe(expected.a);
  expect(view.getBigUint64(at.x, true) & 0xffffffn).toBe(expected.x0);
});

test('modulo addressing: another modulus of the same mode reuses the region, linear addressing rejects it', () => {
  const { view, u32, setM, compile } = machine();
  setM(0, 3); u32(at.r, 0x20);
  const run = compile();
  expect(run(36)).toBe(36);
  expect(u32(at.r)).toBe(0x20); // 12 steps modulo 4
  setM(0, 7); u32(at.r, 0x20);
  const before = reference(view, 0x20, 12, r => 0x20 + ((r - 0x20 + 1) & 7));
  expect(run(36)).toBe(36);
  expect(u32(at.r)).toBe(0x24); // 12 steps modulo 8
  expect(view.getBigUint64(at.a, true)).toBe(before.a);
  setM(0, 0xffffff);
  expect(run(36)).toBe(-1);
  expect(u32(at.r)).toBe(0x24);
});

test('entry guards: a budget below one block, unsupported mode bits and rewritten code leave the state alone', () => {
  const { view, u32, compile } = machine();
  u32(at.r, 0x10);
  const run = compile();
  const a = view.getBigUint64(at.a, true);
  expect(run(2)).toBe(0);
  u32(at.sr, SR_SC);
  expect(run(30)).toBe(-1);
  u32(at.sr, 0);
  u32(at.memP + 4 * 0x101, 0x200048); // add x0,b
  expect(run(30)).toBe(0);
  expect([u32(at.pc), u32(at.r), view.getBigUint64(at.a, true)]).toEqual([0x100, 0x10, a]);
});
