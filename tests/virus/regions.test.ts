import { expect, test } from 'bun:test';
import { createDspJit } from '../../src/jit/dsp563.ts';

// A synthetic DSP56300 register file and X/P memory laid out like the descriptor the engine passes
// (wasm-jit.inc, wasmCompileBlock). Firmware renders cover the instruction semantics (tests/firmware.test.ts);
// these tests reach the entry guards a firmware run cannot steer.
const at = { x: 0, y: 8, a: 16, b: 24, r: 32, n: 64, m: 96, mMask: 128, mModulo: 160, sr: 192, pc: 196, ccrAb: 200,
  ccrAlu: 208, ccrDirty: 216, sp: 220, sc: 224, ss: 256, la: 384, lc: 388, desc: 400, memX: 0x1000, memY: 0x2000, memP: 0x3000, stale: 0x10000, wrote: 0x4400 };
const SIZE = 0x400, BRIDGE = 0x200, SR_SC = 0x2000;
const MODES = 0x400 | 0x800 | SR_SC | 0x4000 | 0x20000 | 0x100000 | 0x200000, SR_LF = 0x8000;
const MASK56 = (1n << 56n) - 1n;
// Program at P:$100, a loop of one block:  mac x0,y0,a x:(r0)+,x0 / add x0,a / bra *-2
const PROGRAM = [0x44d8d2, 0x200040, 0x050fde];
// Classes the engine's va_dsp_classify returned for these words on the supported Virus B firmware; NOP (0) is
// class 0 by its first test.
const NOP = 0;
const CLASSES = new Map([[0x44d8d2, 0x201], [0x200040, 0x002], [0x050fde, 0x10006], [NOP, 0]]);

function machine() {
  const memory = new WebAssembly.Memory({ initial: 2 }), view = new DataView(memory.buffer);
  const desc = [at.x, at.y, at.a, at.b, at.r, at.n, at.m, at.mMask, at.mModulo, at.sr, at.pc, at.ccrAb, at.ccrAlu,
    at.ccrDirty, at.memX, at.memY, at.memP, BRIDGE, SIZE, SIZE, MODES, at.sp, at.sc, at.ss, at.la, at.lc, SR_LF, 1, at.stale, at.wrote];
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
  return { memory, view, u32, setM, compile, jit };
}

/**
 * The interpreter's semantics for the program's instructions (alu_mpy with accumulate and the exec_parallel latch,
 * alu_add, NOP, BRA), run for `count` instructions from `pc` against P memory as it stands.
 */
function interpret(view: DataView, pc: number, r0: number, count: number, next: (r: number) => number) {
  const sext24 = (v: bigint) => BigInt.asIntN(24, v), sext56 = (v: bigint) => BigInt.asIntN(56, v);
  let a = view.getBigUint64(at.a, true), x0 = view.getBigUint64(at.x, true) & 0xffffffn;
  const y0 = view.getBigUint64(at.y, true) & 0xffffffn;
  for (let i = 0; i < count; i++) {
    const op = view.getUint32(at.memP + 4 * pc, true);
    pc++;
    if (op === 0x44d8d2) { // mac x0,y0,a x:(r0)+,x0: the ALU reads x0 before the move loads it
      a = (sext56(a) + sext24(x0) * sext24(y0) * 2n) & MASK56;
      x0 = BigInt(view.getUint32(at.memX + 4 * r0, true)); r0 = next(r0);
    } else if (op === 0x200040) a = (a + ((sext24(x0) << 24n) & MASK56)) & MASK56; // add x0,a
    else if (op === 0x050fde) pc -= 3; // bra *-2
    else if (op !== NOP) throw new Error(`no reference for ${op.toString(16)}`);
  }
  return { pc, a, x0, r0 };
}
const machineState = (view: DataView, u32: (o: number) => number) =>
  ({ pc: u32(at.pc), a: view.getBigUint64(at.a, true), x0: view.getBigUint64(at.x, true) & 0xffffffn, r0: u32(at.r) });

test('a region stops exactly at its budget, inside a block, and matches the interpreter arithmetic', () => {
  const { view, u32, compile, jit } = machine();
  u32(at.r, 0x10);
  const expected = interpret(view, 0x100, 0x10, 31, r => r + 1);
  const run = compile();
  expect(jit.stats.compiled).toBe(1);
  expect(run(31)).toBe(31); // ten 3-instruction iterations and the first instruction of the 11th
  expect(machineState(view, u32)).toEqual(expected);
});

test('modulo addressing: another modulus of the same mode reuses the region, linear addressing rejects it', () => {
  const { view, u32, setM, compile } = machine();
  setM(0, 3); u32(at.r, 0x20);
  const run = compile();
  expect(run(36)).toBe(36);
  expect(u32(at.r)).toBe(0x20); // 12 steps modulo 4
  setM(0, 7); u32(at.r, 0x20);
  const before = interpret(view, 0x100, 0x20, 36, r => 0x20 + ((r - 0x20 + 1) & 7));
  expect(run(36)).toBe(36);
  expect(u32(at.r)).toBe(0x24); // 12 steps modulo 8
  expect(view.getBigUint64(at.a, true)).toBe(before.a);
  setM(0, 0xffffff);
  expect(run(36)).toBe(-1);
  expect(u32(at.r)).toBe(0x24);
});

test('entry guards: no budget, unsupported mode bits and rewritten code leave the state alone', () => {
  const { view, u32, compile } = machine();
  u32(at.r, 0x10);
  const run = compile();
  const a = view.getBigUint64(at.a, true);
  expect(run(0)).toBe(0);
  u32(at.sr, SR_SC);
  expect(run(30)).toBe(-1);
  u32(at.sr, 0);
  u32(at.memP + 4 * 0x101, 0x200048); // add x0,b
  expect(run(30)).toBe(-2); // the fast loop compiles again from the new words
  expect([u32(at.pc), u32(at.r), view.getBigUint64(at.a, true)]).toEqual([0x100, 0x10, a]);
});

test('patched code: the region compiled before the patch is retired, its successor runs both versions', () => {
  const { view, u32, compile, jit } = machine();
  u32(at.r, 0x10);
  const first = compile();
  u32(at.memP + 4 * 0x101, NOP); // the guest patches add x0,a to NOP
  u32(at.pc, 0x101);
  const second = compile(); // a compile at another PC sees the new word
  expect([jit.stats.patched, jit.stats.retired]).toEqual([1, 1]);
  expect(first(30)).toBe(-1);
  for (const op of [NOP, 0x200040, NOP]) {
    u32(at.memP + 4 * 0x101, op);
    const expected = interpret(view, u32(at.pc), u32(at.r), 30, r => r + 1);
    expect(second(30)).toBe(30);
    expect(machineState(view, u32)).toEqual(expected);
  }
});

test('immediate ADD, SUB and CMP #xx take the six bits at bit 24, like the interpreter', () => {
  // A firmware render compiled with an earlier PC threshold differed from the native digest while SUB #xx took
  // them at bit 0: op_Sub_xx and op_Add_xx build TReg56 from a TWord, whose convert shifts by 24.
  const { memory, view, u32, jit } = machine();
  // P:$200 sub #5,a / add #1,b / cmp #2,a / bra *-2, with the classes va_dsp_classify assigns these opcodes
  const program = [0x014584, 0x014188, 0x014285, 0x050fde];
  const classes = new Map([[0x014584, 0x10018], [0x014188, 0x10016], [0x014285, 0x1001a], [0x050fde, 0x10006]]);
  program.forEach((op, i) => u32(at.memP + 4 * (0x200 + i), op));
  const a = 0x00_000003_000000n, b = 0x00_000010_000000n;
  view.setBigUint64(at.a, a, true); view.setBigUint64(at.b, b, true); u32(at.pc, 0x200);
  const run = jit.options.defussDspCompile(memory, at.desc, 0x200, op => classes.get(op) ?? 0xffff) as (budget: number) => number;
  expect(run(4)).toBe(4);
  const a1 = (a - (5n << 24n)) & MASK56;
  expect(view.getBigUint64(at.a, true)).toBe(a1); // 3 - 5 at bit 24
  expect(view.getBigUint64(at.b, true)).toBe((b + (1n << 24n)) & MASK56);
  expect(u32(at.pc)).toBe(0x201);
  expect(u32(at.sr) & 0x5).toBe(0); // CMP: a1 - (2 << 24) neither borrows (a1 is unsigned 56-bit) nor is zero
});
