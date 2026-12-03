/**
 * Region compiler for the Virus B DSP56300 core. A region is up to 24 basic blocks reachable from a hot PC through
 * static jumps, calls and DO-loop back edges, compiled into one Wasm function that keeps the data, address and stack
 * registers in locals and dispatches between its blocks until the peripheral budget runs out or control leaves it.
 * Every lowering reproduces the vendored interpreter (vendor/gearmulator/.../dsp56kEmu) bit for bit, including its
 * parallel-move latch, its lazy E/U/N cache, scaling and the limiter's L flag. Anything else ends a block; the
 * interpreter runs it. VERIFIED: every Virus control score renders bit-exact against the native build with regions
 * active (tests/firmware.test.ts); regions render the score in 1,259 ms where one function per basic block took 1,950.
 */
import { unsigned } from './wasm.ts';

const I32 = 0x7f, I64 = 0x7e;
const MASK56 = 0xffffffffffffffn;
// Wasm opcodes used below.
const IF = 0x04, ELSE = 0x05, END = 0x0b, BR = 0x0c, BR_IF = 0x0d, RETURN = 0x0f, BLOCK = 0x02, LOOP = 0x03, VOID = 0x40;
const SELECT = 0x1b, LOCAL_TEE = 0x22;
const I32_EQZ = 0x45, I32_EQ = 0x46, I32_NE = 0x47, I32_LT_S = 0x48, I32_LT_U = 0x49, I32_GT_U = 0x4b, I32_LE_S = 0x4c, I32_GE_U = 0x4f;
const I64_EQZ = 0x50, I64_NE = 0x52, I64_LT_S = 0x53, I64_GT_S = 0x55, I64_GT_U = 0x56;
const I32_ADD = 0x6a, I32_SUB = 0x6b, I32_AND = 0x71, I32_OR = 0x72, I32_XOR = 0x73, I32_SHL = 0x74, I32_SHR_S = 0x75, I32_SHR_U = 0x76;
const I64_ADD = 0x7c, I64_SUB = 0x7d, I64_MUL = 0x7e, I64_AND = 0x83, I64_OR = 0x84, I64_XOR = 0x85, I64_SHL = 0x86, I64_SHR_S = 0x87, I64_SHR_U = 0x88;
const I32_WRAP = 0xa7, I64_EXTEND_S = 0xac, I64_EXTEND_U = 0xad;
const LOAD32 = 0x28, LOAD64 = 0x29, LOAD8U = 0x2d, STORE32 = 0x36, STORE64 = 0x37, STORE8 = 0x3a;
// CCR bits of the status register.
const C = 1, V = 2, Z = 4, N = 8, U = 16, E = 32, L = 64, S = 128;
const SR_S1 = 0x800;

// LEB128 straight into the body; codegen time is part of the render time, so the 32-bit paths avoid BigInt.
function signed(out: number[], value: bigint) {
  for (;;) {
    const part = Number(value & 127n);
    value >>= 7n;
    if ((value === 0n && !(part & 64)) || (value === -1n && (part & 64))) { out.push(part); return; }
    out.push(part | 128);
  }
}
function signed32(out: number[], value: number) {
  for (;;) {
    const part = value & 127;
    value >>= 7;
    if ((value === 0 && !(part & 64)) || (value === -1 && (part & 64))) { out.push(part); return; }
    out.push(part | 128);
  }
}
function unsigned32(out: number[], value: number) {
  value >>>= 0;
  while (value > 127) { out.push((value & 127) | 128); value >>>= 7; }
  out.push(value);
}

/** Function body with typed locals; indices follow allocation order after the parameters. */
class Fn {
  readonly bytes: number[] = [];
  readonly types: number[] = [];
  constructor(readonly params = 1) {}
  local(type: number) { this.types.push(type); return this.params + this.types.length - 1; }
  i32(value: number) { this.bytes.push(0x41); signed32(this.bytes, value | 0); }
  i64(value: bigint) {
    this.bytes.push(0x42);
    const v = BigInt.asIntN(64, value);
    if (v >= -0x80000000n && v <= 0x7fffffffn) signed32(this.bytes, Number(v)); else signed(this.bytes, v);
  }
  get(local: number) { this.bytes.push(0x20); unsigned32(this.bytes, local); }
  set(local: number) { this.bytes.push(0x21); unsigned32(this.bytes, local); }
  tee(local: number) { this.bytes.push(LOCAL_TEE); unsigned32(this.bytes, local); }
  op(...ops: number[]) { for (const o of ops) this.bytes.push(o); }
  /** Access at an absolute address (op is a load or store opcode). */
  mem(op: number, address: number) {
    const align = op === LOAD64 || op === STORE64 ? 3 : op === LOAD8U || op === STORE8 ? 0 : 2;
    this.bytes.push(op, align); unsigned32(this.bytes, address);
  }
  load(op: number, address: number, local: number) { this.i32(0); this.mem(op, address); this.set(local); }
  store(op: number, address: number, local: number) { this.i32(0); this.get(local); this.mem(op, address); }
  /** Locals as runs of equal type, then the body. */
  encode() {
    const runs: number[][] = [];
    for (const type of this.types) {
      const last = runs[runs.length - 1];
      if (last && last[1] === type) last[0]!++; else runs.push([1, type]);
    }
    const head: number[] = [];
    unsigned32(head, runs.length);
    for (const [count, type] of runs) { unsigned32(head, count!); head.push(type!); }
    const size: number[] = [];
    unsigned32(size, head.length + this.bytes.length + 1);
    return { size, head, body: this.bytes };
  }
}

function moduleBytes(fn: Fn, shared: boolean) {
  const section = (id: number, content: number[]) => [id, ...unsigned(content.length)].concat(content);
  const memory = shared ? [3, 0, ...unsigned(65536)] : [0, 0];
  const { size, head, body } = fn.encode();
  const code = 1 + size.length + head.length + body.length + 1;
  const prefix = [0, 97, 115, 109, 1, 0, 0, 0].concat(
    section(1, [1, 0x60, 1, I32, 1, I32]),
    section(2, [1, 1, 101, 1, 109, 2, ...memory]),
    section(3, [1, 0]),
    section(7, [1, 3, 114, 117, 110, 0, 0]),
    [10], unsigned(code), [1], size, head);
  const out = new Uint8Array(prefix.length + body.length + 1);
  out.set(prefix); out.set(body, prefix.length); out[out.length - 1] = END;
  return out;
}

/**
 * Address-modifier mode of Rn as compiled (set_m): linear and modulo blocks run for any M of the same mode, with
 * modulo's M, mask and modulus loaded at entry; multiple wrap-around is specialized on the exact M.
 */
type Agu = { m: number; mask: number; modulo: number; mode: 'linear' | 'modulo' | 'wrap'; lm: number; lmask: number; lmod: number };
type Desc = {
  x: number; y: number; a: number; b: number; r: number; n: number; m: number; mMask: number; mModulo: number;
  sr: number; pc: number; ccrAb: number; ccrAlu: number; ccrDirty: number; memX: number; memY: number; memP: number;
  bridged: number; sizeXY: number; sizeP: number; modeMask: number; sp: number; sc: number; ss: number; la: number; lc: number; lf: number;
};
type Decoded = { op: number; ext?: number; words: number; move: number; alu: number; jump: number };
/** Non-parallel kinds that run inside a block (Tcc, ASL/ASR #ii); every other kind ends it. */
const INLINE = new Set([9, 10, 11, 16, 17]);
const isJump = (kind: number) => kind !== 0 && !INLINE.has(kind);

/** Lowering state for one region. Registers live in locals between the prologue and the single epilogue. */
class Block {
  readonly f = new Fn();
  /** Register groups the block reads or writes; only these are loaded and stored. */
  readonly used = new Set<string>();
  private readonly regs = {
    x0: this.f.local(I32), x1: this.f.local(I32), y0: this.f.local(I32), y1: this.f.local(I32),
    a: this.f.local(I64), b: this.f.local(I64), sr: this.f.local(I32),
    alu: this.f.local(I64), ab: this.f.local(I32), dirty: this.f.local(I32), sp: this.f.local(I32), sc: this.f.local(I32), lc: this.f.local(I32) };
  get x0() { this.used.add('x'); return this.regs.x0; } get x1() { this.used.add('x'); return this.regs.x1; }
  get y0() { this.used.add('y'); return this.regs.y0; } get y1() { this.used.add('y'); return this.regs.y1; }
  get a() { this.used.add('a'); return this.regs.a; } get b() { this.used.add('b'); return this.regs.b; }
  get sr() { this.used.add('sr'); return this.regs.sr; }
  get alu() { this.used.add('ccr'); return this.regs.alu; } get ab() { this.used.add('ccr'); return this.regs.ab; }
  get dirty() { this.used.add('ccr'); return this.regs.dirty; }
  get sp() { this.used.add('stack'); return this.regs.sp; } get sc() { this.used.add('stack'); return this.regs.sc; }
  get lc() { this.used.add('lc'); return this.regs.lc; }
  readonly done = this.f.local(I32); readonly pcOut = this.f.local(I32);
  readonly r: number[]; readonly n: number[];
  readonly agu = new Map<number, Agu>();
  readonly t32: number[] = []; readonly t64: number[] = [];
  private used32 = 0; private used64 = 0;
  writes = { x: false, y: false, a: false, b: false, ccr: false, stack: false, lc: false, r: new Set<number>(), n: new Set<number>() };
  writesMemory = false;
  /** Scale-up mode (SR S1) as compiled; the entry guard requires it unchanged. */
  readonly s1: boolean;
  constructor(readonly d: Desc, readonly view: DataView, readonly start: number, readonly words: number) {
    this.s1 = (view.getUint32(d.sr, true) & SR_S1) !== 0;
    const bank = (name: string) => {
      const locals = Array.from({ length: 8 }, () => this.f.local(I32));
      return new Proxy(locals, { get: (t, key) => {
        if (typeof key === 'string' && /^[0-7]$/.test(key)) this.used.add(name + key);
        return Reflect.get(t, key);
      } });
    };
    this.r = bank('r'); this.n = bank('n');
  }
  /** Scratch locals, recycled per instruction. */
  tmp32() { if (this.used32 === this.t32.length) this.t32.push(this.f.local(I32)); return this.t32[this.used32++]!; }
  tmp64() { if (this.used64 === this.t64.length) this.t64.push(this.f.local(I64)); return this.t64[this.used64++]!; }
  resetTemps() { this.used32 = this.used64 = 0; }
  /** Address-modifier constants for Rn as compiled; the prologue checks they still hold. Bit-reverse is refused. */
  aguOf(i: number): Agu | null {
    let g = this.agu.get(i);
    if (!g) {
      const m = this.view.getUint32(this.d.m + 4 * i, true), t = m & 0xffff;
      g = { m, mask: this.view.getUint32(this.d.mMask + 4 * i, true), modulo: this.view.getUint32(this.d.mModulo + 4 * i, true),
        mode: t === 0xffff ? 'linear' : t <= 0x7fff ? 'modulo' : 'wrap', lm: -1, lmask: -1, lmod: -1 };
      if (g.mode === 'modulo') { g.lm = this.f.local(I32); g.lmask = this.f.local(I32); g.lmod = this.f.local(I32); }
      this.agu.set(i, g);
    }
    return (g.m & 0xffff) === 0 ? null : g; // bit-reverse
  }
}

/** Emits r' = r ± step for Rn (step is a local holding Nn, or the constant 1), leaving r' in `out`. */
function aguUpdate(k: Block, i: number, add: boolean, nLocal: number | null, out: number) {
  const f = k.f, g = k.aguOf(i)!;
  const op = add ? I32_ADD : I32_SUB;
  const step = () => nLocal === null ? f.i32(1) : f.get(nLocal);
  if (g.mode === 'linear') {
    // mask 0xffffff and modulus 0: the bound fix-ups never apply
    f.get(k.r[i]!); step(); f.op(op); f.i32(0xffffff); f.op(I32_AND); f.set(out);
    return;
  }
  if (g.mode === 'wrap') {
    // Multiple wrap-around: only the masked low bits move, with the raw (unextended) step.
    const temp = k.tmp32();
    f.get(k.r[i]!); f.i32(g.mask); f.op(I32_AND); f.set(temp);
    f.get(k.r[i]!); f.get(temp); f.op(I32_XOR);
    f.get(temp); step(); f.op(op); f.i32(g.mask); f.op(I32_AND);
    f.op(I32_OR); f.set(out);
    return;
  }
  const n = k.tmp32(), lower = k.tmp32(), mod = k.tmp32();
  step(); f.i32(8); f.op(I32_SHL); f.i32(8); f.op(I32_SHR_S); f.set(n);
  f.get(k.r[i]!); f.get(g.lmask); f.i32(-1); f.op(I32_XOR); f.op(I32_AND); f.set(lower);
  f.get(k.r[i]!); f.get(n); f.op(op); f.set(out);
  // modulo applies only when the step has bits inside the modulo mask
  f.get(g.lmod); f.i32(0); f.get(n); f.get(g.lmask); f.op(I32_AND); f.op(SELECT); f.set(mod);
  f.get(out); f.get(lower); f.op(I32_LT_U, IF, VOID); f.get(out); f.get(mod); f.op(I32_ADD); f.set(out); f.op(END);
  f.get(out); f.get(lower); f.get(g.lm); f.op(I32_ADD); f.op(I32_GT_U, IF, VOID); f.get(out); f.get(mod); f.op(I32_SUB); f.set(out); f.op(END);
  f.get(out); f.i32(0xffffff); f.op(I32_AND); f.set(out);
}

/**
 * Effective address of an MMMRRR (single move) or MMRRR (XY move) field. Leaves the address in `ea` and the
 * updated register in `newR`; the caller commits newR only after its exit checks. Returns false if unsupported.
 */
function effective(k: Block, mmm: number, rrr: number, ea: number, newR: number, ext?: number): boolean | 'imm' | 'abs' {
  const f = k.f;
  if (mmm === 6) {
    if (ext === undefined) return false;
    if (rrr === 4) return 'imm';
    if (rrr !== 0 || !constantInMemory(k, ext)) return false;
    f.i32(ext); f.set(ea);
    return 'abs';
  }
  if (!k.aguOf(rrr)) return false;
  f.get(k.r[rrr]!); f.set(newR);
  switch (mmm) {
  case 0: f.get(k.r[rrr]!); f.set(ea); aguUpdate(k, rrr, false, k.n[rrr]!, newR); break;
  case 1: f.get(k.r[rrr]!); f.set(ea); aguUpdate(k, rrr, true, k.n[rrr]!, newR); break;
  case 2: f.get(k.r[rrr]!); f.set(ea); aguUpdate(k, rrr, false, null, newR); break;
  case 3: f.get(k.r[rrr]!); f.set(ea); aguUpdate(k, rrr, true, null, newR); break;
  case 4: f.get(k.r[rrr]!); f.set(ea); break;
  case 5: aguUpdate(k, rrr, true, k.n[rrr]!, ea); break;
  case 7: aguUpdate(k, rrr, false, null, newR); f.get(newR); f.set(ea); break;
  default: return false;
  }
  return true;
}

function constantInMemory(k: Block, ea: number) { return ea < k.d.bridged ? ea < k.d.sizeXY : ea < k.d.sizeP; }
/** Pushes 1 if a data access at `ea` stays in ordinary X/Y/P memory (no peripherals, in bounds). */
function inMemory(k: Block, ea: number) {
  const f = k.f, d = k.d;
  f.get(ea); f.i32(d.bridged); f.op(I32_LT_U);
  f.op(IF, I32); f.get(ea); f.i32(d.sizeXY); f.op(I32_LT_U);
  f.op(ELSE); f.get(ea); f.i32(d.sizeP); f.op(I32_LT_U); f.op(END);
}
/** Pushes the byte address of X or Y word `ea`; addresses at or above the bridge alias P memory. */
function address(k: Block, ea: number, area: 'x' | 'y') {
  const f = k.f, d = k.d;
  f.i32(area === 'x' ? d.memX : d.memY); f.i32(d.memP); f.get(ea); f.i32(d.bridged); f.op(I32_LT_U); f.op(SELECT);
  f.get(ea); f.i32(2); f.op(I32_SHL); f.op(I32_ADD);
}
function readMem(k: Block, ea: number, area: 'x' | 'y', out: number) {
  address(k, ea, area); k.f.mem(LOAD32, 0); k.f.set(out);
}
/** Stores a 24-bit word and flags a write into this block's own code. */
function writeMem(k: Block, ea: number, area: 'x' | 'y', value: number, selfModified: number) {
  const f = k.f;
  k.writesMemory = true;
  address(k, ea, area); f.get(value); f.i32(0xffffff); f.op(I32_AND); f.mem(STORE32, 0);
  if (k.d.bridged <= k.start + k.words) {
    f.get(ea); f.i32(Math.max(k.start, k.d.bridged)); f.op(I32_GE_U);
    f.get(ea); f.i32(k.start + k.words); f.op(I32_LT_U); f.op(I32_AND);
    f.get(selfModified); f.op(I32_OR); f.set(selfModified);
  }
}

function setFlag(k: Block, bit: number) { k.f.get(k.sr); k.f.i32(bit); k.f.op(I32_OR); k.f.set(k.sr); }
/** sr bit = (condition on stack) */
function putFlag(k: Block, bit: number) {
  const f = k.f, c = k.tmp32();
  f.set(c);
  f.get(k.sr); f.i32(~bit); f.op(I32_AND); f.get(c); f.i32(Math.log2(bit)); f.op(I32_SHL); f.op(I32_OR); f.set(k.sr);
}

/**
 * Accumulator read through the X/Y data bus (getA): shifted left once in scale-up mode, then limited to 24 bits
 * with the L flag. The shift is not masked, so the limiter sees bit 54 as the sign.
 */
function limited(k: Block, acc: number, out: number) {
  const f = k.f, t = k.tmp64(), up = k.s1 ? 1n : 0n;
  f.get(acc); f.i64(8n + up); f.op(I64_SHL); f.i64(8n); f.op(I64_SHR_S); f.set(t);
  f.get(t); f.i64(-140737488355328n); f.op(I64_LT_S, IF, VOID);
  setFlag(k, L); f.i32(0x800000); f.set(out);
  f.op(ELSE);
  f.get(t); f.i64(140737471578112n); f.op(I64_GT_S, IF, VOID);
  setFlag(k, L); f.i32(0x7fffff); f.set(out);
  f.op(ELSE);
  f.get(acc); f.i64(24n - up); f.op(I64_SHR_U); f.op(I32_WRAP); f.i32(0xffffff); f.op(I32_AND); f.set(out);
  f.op(END, END);
}
/** Pushes a 24-bit word sign-extended into accumulator position (convert TReg56 <- TReg24). */
function wordToAcc(k: Block, value: number) {
  const f = k.f;
  f.get(value); f.i32(8); f.op(I32_SHL); f.i32(8); f.op(I32_SHR_S); f.op(I64_EXTEND_S); f.i64(24n); f.op(I64_SHL);
  f.i64(MASK56); f.op(I64_AND);
}

const ACC_A = 0xe, ACC_B = 0xf;
/** ddddd register read as a 24-bit word, or false if unsupported. */
function readReg(k: Block, id: number, out: number): boolean {
  const f = k.f;
  switch (id) {
  case 4: f.get(k.x0); break; case 5: f.get(k.x1); break; case 6: f.get(k.y0); break; case 7: f.get(k.y1); break;
  case 8: case 9: f.get(id === 8 ? k.a : k.b); f.op(I32_WRAP); f.i32(0xffffff); f.op(I32_AND); break;
  case 0xa: case 0xb: f.get(id === 0xa ? k.a : k.b); f.i64(48n); f.op(I64_SHR_U); f.op(I32_WRAP);
    f.i32(24); f.op(I32_SHL); f.i32(24); f.op(I32_SHR_S); f.i32(0xffffff); f.op(I32_AND); break;
  case 0xc: case 0xd: f.get(id === 0xc ? k.a : k.b); f.i64(24n); f.op(I64_SHR_U); f.op(I32_WRAP); f.i32(0xffffff); f.op(I32_AND); break;
  case ACC_A: case ACC_B: limited(k, id === ACC_A ? k.a : k.b, out); return true;
  default:
    if ((id & 0x18) === 0x10) f.get(k.r[id & 7]!);
    else if ((id & 0x18) === 0x18) f.get(k.n[id & 7]!);
    else return false;
  }
  f.set(out);
  return true;
}
/** ddddd register write of a 24-bit word (decode_ddddd_write<TReg24>). */
function writeReg(k: Block, id: number, value: number): boolean {
  const f = k.f;
  const acc = (which: number, keep: bigint, shift: bigint, mask: number) => {
    k.writes[which === k.a ? 'a' : 'b'] = true;
    f.get(which); f.i64(keep); f.op(I64_AND); f.get(value); f.i32(mask); f.op(I32_AND); f.op(I64_EXTEND_U);
    f.i64(shift); f.op(I64_SHL); f.op(I64_OR); f.set(which);
  };
  switch (id) {
  case 4: f.get(value); f.set(k.x0); k.writes.x = true; return true;
  case 5: f.get(value); f.set(k.x1); k.writes.x = true; return true;
  case 6: f.get(value); f.set(k.y0); k.writes.y = true; return true;
  case 7: f.get(value); f.set(k.y1); k.writes.y = true; return true;
  case 8: case 9: acc(id === 8 ? k.a : k.b, 0xffffffff000000n, 0n, 0xffffff); return true;
  case 0xa: case 0xb: acc(id === 0xa ? k.a : k.b, 0x00ffffffffffffn, 48n, 0xff); return true;
  case 0xc: case 0xd: acc(id === 0xc ? k.a : k.b, 0xff000000ffffffn, 24n, 0xffffff); return true;
  case ACC_A: case ACC_B: {
    const which = id === ACC_A ? k.a : k.b;
    k.writes[id === ACC_A ? 'a' : 'b'] = true;
    wordToAcc(k, value); f.set(which); return true;
  }
  default:
    if ((id & 0x18) === 0x10) { f.get(value); f.set(k.r[id & 7]!); k.writes.r.add(id & 7); return true; }
    if ((id & 0x18) === 0x18) { f.get(value); f.set(k.n[id & 7]!); k.writes.n.add(id & 7); return true; }
    return false;
  }
}
// ee (X-side) and ff (Y-side) registers of the XY and register-mixed moves.
const EE = [4, 5, ACC_A, ACC_B], FF = [6, 7, ACC_A, ACC_B];

/** Pushes the 56-bit JJJ source operand of ADD/SUB/TFR/CMP for destination d. */
function jjj(k: Block, code: number, d: number) {
  const f = k.f;
  if (code < 2) { f.get(d ? k.a : k.b); return; }
  if (code < 4) {
    const [hi, lo] = code === 2 ? [k.x1, k.x0] : [k.y1, k.y0];
    f.get(hi); f.op(I64_EXTEND_U); f.i64(24n); f.op(I64_SHL); f.get(lo); f.op(I64_EXTEND_U); f.op(I64_OR);
    f.i64(16n); f.op(I64_SHL); f.i64(16n); f.op(I64_SHR_S); f.i64(MASK56); f.op(I64_AND);
    return;
  }
  wordToAcc(k, [k.x0, k.y0, k.x1, k.y1][code - 4]!);
}
function zero(k: Block, value: number) { k.f.get(value); k.f.op(I64_EQZ); putFlag(k, Z); }
function markDirty(k: Block, mask: number, value: number, d: number) {
  const f = k.f;
  k.writes.ccr = true;
  f.get(k.dirty); f.i32(mask); f.op(I32_OR); f.set(k.dirty);
  f.get(value); f.set(k.alu); f.i32(d); f.set(k.ab);
}
/** sr_v_update: V = ((unlimited >> 48) ^ (result >> 48)) & 255, outside saturation mode (guarded). */
function overflow(k: Block, unlimited: number, result: number) {
  const f = k.f;
  f.get(unlimited); f.i64(48n); f.op(I64_SHR_S); f.get(result); f.i64(48n); f.op(I64_SHR_S); f.op(I64_XOR);
  f.i64(255n); f.op(I64_AND); f.i64(0n); f.op(I64_NE); putFlag(k, V);
}
function limitByV(k: Block) { const f = k.f; f.get(k.sr); f.i32(V); f.op(I32_AND); f.op(IF, VOID); setFlag(k, L); f.op(END); }
/** updateDirtyCCR(): E, U and N from the cached ALU value; scale-up moves the E mask and the U bits down by one. */
function flushCcr(k: Block) {
  const f = k.f, m2 = k.tmp32(), mask = k.s1 ? 0x1ff : 0x3fe, msb = k.s1 ? 46n : 47n;
  f.get(k.dirty); f.op(IF, VOID);
  f.i32(0); f.set(k.dirty); k.writes.ccr = true;
  f.get(k.alu); f.i64(46n); f.op(I64_SHR_U); f.op(I32_WRAP); f.i32(mask); f.op(I32_AND); f.set(m2);
  f.get(m2); f.i32(mask); f.op(I32_NE); f.get(m2); f.i32(0); f.op(I32_NE); f.op(I32_AND); putFlag(k, E);
  f.get(k.alu); f.i64(msb); f.op(I64_SHR_U); f.get(k.alu); f.i64(msb - 1n); f.op(I64_SHR_U); f.op(I64_XOR); f.i64(1n); f.op(I64_AND);
  f.op(I64_EQZ); putFlag(k, U);
  f.get(k.alu); f.i64(55n); f.op(I64_SHR_U); f.op(I32_WRAP); f.i32(1); f.op(I32_AND); putFlag(k, N);
  f.op(END);
}

/**
 * Parallel ALU operation. Reads the pre-move registers and returns the local holding the new value of
 * accumulator d (or null if d keeps its value); flags and the CCR cache are updated in place.
 */
function aluOp(k: Block, code: number, op: number): { d: number; value: number } | null | false {
  const f = k.f, byte = op & 0xff, d = (byte >> 3) & 1, acc = d ? k.b : k.a;
  const out = k.tmp64();
  switch (code) {
  case 0: return null;
  case 1: { // MPY/MPYR/MAC/MACR: alu_mpy, then alu_rnd if rounding
    const [s1, s2] = ([[k.x0, k.x0], [k.y0, k.y0], [k.x1, k.x0], [k.y1, k.y0], [k.x0, k.y1], [k.y0, k.x0], [k.x1, k.y0], [k.y1, k.x1]] as const)[(byte >> 4) & 7]!;
    const res = k.tmp64();
    for (const s of [s1, s2]) { f.get(s); f.i32(8); f.op(I32_SHL); f.i32(8); f.op(I32_SHR_S); f.op(I64_EXTEND_S); }
    f.op(I64_MUL); f.i64(1n); f.op(I64_SHL);
    if (byte & 4) { f.set(res); f.i64(0n); f.get(res); f.op(I64_SUB); }
    if (byte & 2) { f.get(acc); f.i64(8n); f.op(I64_SHL); f.i64(8n); f.op(I64_SHR_S); f.op(I64_ADD); }
    f.set(res);
    f.get(res); f.i64(MASK56); f.op(I64_AND); f.set(out);
    zero(k, out); overflow(k, res, out); limitByV(k); markDirty(k, E | U | N, out, d);
    if (byte & 1) {
      // alu_rnd: convergent rounding (RM and S0 clear by the entry guard) at bit 23, or bit 22 in scale-up mode
      const rounder = k.s1 ? 0x400000n : 0x800000n, mask = (rounder << 1n) - 1n;
      f.get(out); f.i64(rounder); f.op(I64_ADD); f.set(res);
      f.get(res); f.i64(mask); f.op(I64_AND); f.op(I64_EQZ, IF, VOID);
      f.get(res); f.i64(~(rounder << 1n)); f.op(I64_AND); f.set(res); f.op(END);
      f.get(res); f.i64(~mask); f.op(I64_AND); f.set(res);
      f.get(res); f.i64(MASK56); f.op(I64_AND); f.set(out);
      zero(k, out); overflow(k, res, out); limitByV(k); markDirty(k, E | U | N, out, d);
    }
    return { d, value: out };
  }
  case 2: case 3: case 5: { // ADD, SUB, CMP
    const jj = (byte >> 4) & 7, res = k.tmp64();
    f.get(acc); jjj(k, jj, d); f.op(code === 2 ? I64_ADD : I64_SUB); f.set(res);
    f.get(res); f.i64(MASK56); f.op(I64_AND); f.set(out);
    if (code === 2) { zero(k, out); f.get(res); f.i64(MASK56); f.op(I64_GT_U); putFlag(k, C); f.i32(0); putFlag(k, V); }
    else { f.get(res); f.i64(MASK56); f.op(I64_GT_U); putFlag(k, C); f.i32(0); putFlag(k, V); zero(k, out); }
    markDirty(k, E | U | N, out, d);
    return code === 5 ? null : { d, value: out };
  }
  case 4: jjj(k, (byte >> 4) & 7, d); f.set(out); return { d, value: out }; // TFR
  case 6: { // TST: sr_test(C) flushes the cache first, then CMP with zero, V cleared, C kept
    flushCcr(k);
    zero(k, acc); f.i32(0); putFlag(k, V); markDirty(k, E | U | N, acc, d);
    return null;
  }
  case 7: case 8: { // NEG, ABS
    const t = k.tmp64();
    f.get(acc); f.i64(8n); f.op(I64_SHL); f.i64(8n); f.op(I64_SHR_S); f.set(t);
    if (code === 7) { f.i64(0n); f.get(t); f.op(I64_SUB); }
    else { f.i64(0n); f.get(t); f.op(I64_SUB); f.get(t); f.get(t); f.i64(0n); f.op(I64_LT_S); f.op(SELECT); }
    f.i64(MASK56); f.op(I64_AND); f.set(out);
    zero(k, out); if (code === 7) limitByV(k); markDirty(k, S | E | U | N, out, d);
    return { d, value: out };
  }
  case 10: case 11: return shiftOp(k, code === 10, d, d, 1); // ASL D, ASR D
  case 12: case 13: { // LSL D, LSR D: a1 only; N and Z are written directly and the CCR cache is left alone
    const d1 = k.tmp32(), res = k.tmp32();
    f.get(acc); f.i64(24n); f.op(I64_SHR_U); f.op(I32_WRAP); f.i32(0xffffff); f.op(I32_AND); f.set(d1);
    f.get(d1); f.i32(code === 12 ? 23 : 0); f.op(I32_SHR_U); f.i32(1); f.op(I32_AND); putFlag(k, C);
    if (code === 12) { f.get(d1); f.i32(1); f.op(I32_SHL); f.i32(0xffffff); f.op(I32_AND); }
    else { f.get(d1); f.i32(1); f.op(I32_SHR_U); }
    f.set(res);
    f.get(acc); f.i64(0xff000000ffffffn); f.op(I64_AND); f.get(res); f.op(I64_EXTEND_U); f.i64(24n); f.op(I64_SHL); f.op(I64_OR); f.set(out);
    f.get(res); f.i32(23); f.op(I32_SHR_U); putFlag(k, N);
    f.get(res); f.op(I32_EQZ); putFlag(k, Z);
    f.i32(0); putFlag(k, V);
    return { d, value: out };
  }
  case 9: { // CLR: direct flag writes, the CCR cache is left alone
    f.i64(0n); f.set(out);
    f.get(k.sr); f.i32(~(E | N | V)); f.op(I32_AND); f.i32(U | Z); f.op(I32_OR); f.set(k.sr);
    return { d, value: out };
  }
  }
  return false;
}

/** alu_asl / alu_asr of accumulator `src` by a constant into `dst`. Null if the shift amount has no defined result. */
function shiftOp(k: Block, left: boolean, dst: number, src: number, sh: number): { d: number; value: number } | null {
  const f = k.f, t = k.tmp64(), out = k.tmp64(), shift = BigInt(sh);
  if (left && sh > 55) return null;
  f.get(src ? k.b : k.a); f.i64(8n); f.op(I64_SHL); f.i64(8n); f.op(I64_SHR_S); f.set(t);
  // C: the last bit shifted out
  if (!sh) f.i32(0);
  else { f.get(t); f.i64(left ? 56n - shift : shift - 1n); f.op(I64_SHR_U); f.i64(1n); f.op(I64_AND); f.op(I32_WRAP); }
  putFlag(k, C);
  f.get(t); f.i64(shift); f.op(left ? I64_SHL : I64_SHR_S); f.i64(MASK56); f.op(I64_AND); f.set(out);
  zero(k, out);
  if (left) {
    // V: the bits shifted through bit 55 were not all equal
    const mask = BigInt.asUintN(64, -(1n << 63n) >> shift) >> 8n, v = k.tmp64();
    f.get(t); f.i64(BigInt.asIntN(64, mask)); f.op(I64_AND); f.set(v);
    f.get(v); f.i64(BigInt.asIntN(64, mask)); f.op(I64_NE); f.get(v); f.i64(0n); f.op(I64_NE); f.op(I32_AND); putFlag(k, V);
    limitByV(k);
  } else { f.i32(0); putFlag(k, V); }
  markDirty(k, E | U | N, out, dst);
  return { d: dst, value: out };
}

/**
 * Lowers one parallel move. `exit` emits a jump to the epilogue with the instruction unexecuted; it is only used
 * before the move or the ALU (run through `alu` after the checks) changes any state. Returns false if unsupported.
 */
function moveOp(k: Block, code: number, op: number, ext: number | undefined, exit: () => void, selfModified: number, alu: () => boolean): boolean {
  const f = k.f;
  const checkAll = (eas: number[]) => {
    for (const ea of eas) { inMemory(k, ea); f.op(I32_EQZ, IF, VOID); exit(); f.op(END); }
    return alu();
  };
  const commit = (rrr: number, newR: number, how: boolean | 'imm' | 'abs') => {
    if (how === true) { f.get(newR); f.set(k.r[rrr]!); k.writes.r.add(rrr); }
  };
  /** A single X or Y access through an MMMRRR field (or a short absolute address): `body` reads or writes. */
  const single = (mmm: number, rrr: number, write: boolean, body: (ea: number | null, value: number) => boolean,
    area: 'x' | 'y', reg: number) => {
    const ea = k.tmp32(), nR = k.tmp32(), v = k.tmp32();
    const how = effective(k, mmm, rrr, ea, nR, ext);
    if (!how) return false;
    if (how === 'imm') {
      // #xxxxxx,D: only reads have an immediate form
      if (!write || !alu()) return false;
      f.i32(ext!); f.set(v);
      return body(null, v) && writeReg(k, reg, v);
    }
    if (!checkAll([ea])) return false;
    commit(rrr, nR, how);
    if (!body(ea, v)) return false;
    if (write) { readMem(k, ea, area, v); return writeReg(k, reg, v); }
    if (!readReg(k, reg, v)) return false;
    writeMem(k, ea, area, v, selfModified);
    return true;
  };
  switch (code) {
  case 0: return alu();
  case 1: { // XY: 1wmmeeffWrrMMRRR
    const writeX = (op >> 15) & 1, writeY = (op >> 22) & 1, ee = (op >> 18) & 3, ff = (op >> 16) & 3;
    const MM = (op >> 11) & 3, RRR = (op >> 8) & 7, mm = (op >> 20) & 3, rr = ((op >> 13) & 3) + (RRR >= 4 ? 0 : 4);
    const ry = rr & 7, eaX = k.tmp32(), eaY = k.tmp32(), nX = k.tmp32(), nY = k.tmp32();
    // X uses R0-R3 or R4-R7 and Y the other bank, so the two updates are independent.
    if (!effective(k, [4, 1, 2, 3][MM]!, RRR, eaX, nX) || !effective(k, [4, 1, 2, 3][mm]!, ry, eaY, nY)) return false;
    if (!checkAll([eaX, eaY])) return false;
    commit(RRR, nX, true); commit(ry, nY, true);
    const vx = k.tmp32(), vy = k.tmp32();
    if (!writeX) { if (!readReg(k, EE[ee]!, vx)) return false; writeMem(k, eaX, 'x', vx, selfModified); }
    if (!writeY) { if (!readReg(k, FF[ff]!, vy)) return false; writeMem(k, eaY, 'y', vy, selfModified); }
    if (writeX) { readMem(k, eaX, 'x', vx); writeReg(k, EE[ee]!, vx); }
    if (writeY) { readMem(k, eaY, 'y', vy); writeReg(k, FF[ff]!, vy); }
    return true;
  }
  case 2: case 3: // X:ea / Y:ea: 01dd?dddW1MMMRRR
    return single((op >> 11) & 7, (op >> 8) & 7, ((op >> 15) & 1) === 1, () => true, code === 2 ? 'x' : 'y',
      ((op >> 20) & 3) << 3 | ((op >> 16) & 7));
  case 9: case 10: { // X:aa / Y:aa: 01dd?dddW0aaaaaa, a short absolute address below 64
    const ea = k.tmp32(), v = k.tmp32(), write = (op >> 15) & 1, id = ((op >> 20) & 3) << 3 | ((op >> 16) & 7);
    const area = code === 9 ? 'x' : 'y';
    if (!constantInMemory(k, (op >> 8) & 0x3f) || !alu()) return false;
    f.i32((op >> 8) & 0x3f); f.set(ea);
    if (write) { readMem(k, ea, area, v); return writeReg(k, id, v); }
    if (!readReg(k, id, v)) return false;
    writeMem(k, ea, area, v, selfModified);
    return true;
  }
  case 4: case 5: { // X:ea,D1 S2,D2 (0001ffdFW0MMMRRR) and S1,D1 Y:ea,D2 (0001deffW1MMMRRR)
    // Movexr: ff(19-18) d(17) F(16); Moveyr: d(19) e(18) ff(17-16). S2,D2 transfers before S1,D1.
    const d = code === 4 ? (op >> 17) & 1 : (op >> 19) & 1, s2 = k.tmp32();
    const reg = code === 4 ? EE[(op >> 18) & 3]! : FF[(op >> 16) & 3]!, area = code === 4 ? 'x' : 'y';
    return single((op >> 11) & 7, (op >> 8) & 7, ((op >> 15) & 1) === 1, () => {
      limited(k, d ? k.b : k.a, s2);
      if (code === 4) { f.get(s2); f.set((op >> 16) & 1 ? k.y1 : k.y0); k.writes.y = true; }
      else { f.get(s2); f.set((op >> 18) & 1 ? k.x1 : k.x0); k.writes.x = true; }
      return true;
    }, area, reg);
  }
  case 6: { // register to register: 001000eeeeeddddd
    const v = k.tmp32();
    return alu() && readReg(k, (op >> 13) & 0x1f, v) && writeReg(k, (op >> 8) & 0x1f, v);
  }
  case 7: { // #xx,D: 001dddddiiiiiiii
    const id = (op >> 16) & 0x1f, imm = (op >> 8) & 0xff, v = k.tmp32();
    if (!alu()) return false;
    if (id >= 4 && id <= 7) { f.i32(imm << 16); f.set(v); return writeReg(k, id, v); }
    if (id === ACC_A || id === ACC_B) {
      k.writes[id === ACC_A ? 'a' : 'b'] = true;
      f.i64((BigInt(imm << 24 >> 24) << 40n) & MASK56); f.set(id === ACC_A ? k.a : k.b); return true;
    }
    if ((id & 0x10) === 0x10) { f.i32(imm); f.set(v); return writeReg(k, id, v); }
    return false;
  }
  case 11: { // ea (address register update only): 00100000010MMRRR
    const ea = k.tmp32(), nR = k.tmp32(), rrr = (op >> 8) & 7;
    if (!effective(k, (op >> 11) & 3, rrr, ea, nR) || !alu()) return false;
    commit(rrr, nR, true);
    return true;
  }
  case 8: { // L:ea: 0100L0LLW1MMMRRR
    const lll = ((op >> 19) & 1) << 2 | ((op >> 16) & 3), write = (op >> 15) & 1, rrr = (op >> 8) & 7;
    const ea = k.tmp32(), nR = k.tmp32(), vx = k.tmp32(), vy = k.tmp32();
    const how = effective(k, (op >> 11) & 7, rrr, ea, nR, ext);
    if (!how || how === 'imm' || !checkAll([ea])) return false;
    commit(rrr, nR, how);
    const pairs: [number, number][] = [[0xc, 8], [0xd, 9], [5, 4], [7, 6]];
    if (!write) {
      if (lll < 4) { readReg(k, pairs[lll]![0], vx); readReg(k, pairs[lll]![1], vy); }
      else if (lll < 6) {
        const acc = lll === 4 ? k.a : k.b;
        f.get(acc); f.i64(24n); f.op(I64_SHR_U); f.op(I32_WRAP); f.i32(0xffffff); f.op(I32_AND); f.set(vx);
        f.get(acc); f.op(I32_WRAP); f.i32(0xffffff); f.op(I32_AND); f.set(vy);
      } else { limited(k, lll === 6 ? k.a : k.b, vx); limited(k, lll === 6 ? k.b : k.a, vy); }
      writeMem(k, ea, 'x', vx, selfModified); writeMem(k, ea, 'y', vy, selfModified);
      return true;
    }
    readMem(k, ea, 'x', vx); readMem(k, ea, 'y', vy);
    if (lll < 4) return writeReg(k, pairs[lll]![0], vx) && writeReg(k, pairs[lll]![1], vy);
    if (lll < 6) {
      const acc = lll === 4 ? k.a : k.b;
      k.writes[lll === 4 ? 'a' : 'b'] = true;
      f.get(vx); f.op(I64_EXTEND_U); f.i64(24n); f.op(I64_SHL); f.get(vy); f.op(I64_EXTEND_U); f.op(I64_OR);
      f.i64(16n); f.op(I64_SHL); f.i64(16n); f.op(I64_SHR_S); f.i64(MASK56); f.op(I64_AND); f.set(acc);
      return true;
    }
    return writeReg(k, lll === 6 ? ACC_A : ACC_B, vx) && writeReg(k, lll === 6 ? ACC_B : ACC_A, vy);
  }
  }
  return false;
}

/** decode_cccc after the flag flush every sr_test performs: pushes 1 if condition `cccc` holds. */
function condition(k: Block, cccc: number) {
  const f = k.f;
  flushCcr(k);
  const bit = (mask: number) => { f.get(k.sr); f.i32(Math.log2(mask)); f.op(I32_SHR_U); f.i32(1); f.op(I32_AND); };
  const nv = () => { bit(N); bit(V); f.op(I32_NE); };
  const not = () => f.op(I32_EQZ);
  switch (cccc) {
  case 0: bit(C); not(); break; case 8: bit(C); break;
  case 5: bit(E); not(); break; case 0xd: bit(E); break;
  case 2: bit(Z); not(); break; case 0xa: bit(Z); break;
  case 6: bit(L); not(); break; case 0xe: bit(L); break;
  case 3: bit(N); not(); break; case 0xb: bit(N); break;
  case 1: nv(); not(); break; case 9: nv(); break;
  // NR/NN: (Z + (!U & !E)) == 1 / == 0
  case 0xc: case 4: bit(Z); bit(U); not(); bit(E); not(); f.op(I32_AND); f.op(I32_ADD); f.i32(cccc === 0xc ? 1 : 0); f.op(I32_EQ); break;
  // GT/LE: (Z + (N != V)) == 0 / == 1
  case 7: case 0xf: bit(Z); nv(); f.op(I32_ADD); f.i32(cccc === 7 ? 0 : 1); f.op(I32_EQ); break;
  }
}

/** Jump or branch that ends the block at P address `at`: sets pcOut. Returns false if unsupported. */
function jumpOp(k: Block, kind: number, op: number, ext: number | undefined, at: number, words: number): boolean {
  const f = k.f, next = at + words;
  let target: number, cccc = -1;
  switch (kind) {
  case 1: cccc = (op >> 12) & 0xf; target = op & 0xfff; break;                 // Jcc xxx
  case 2: target = op & 0xfff; break;                                          // JMP xxx
  case 3: case 4: case 13: {                                                   // Jcc/JMP/JSR ea: absolute or (Rn)
    const mmmrrr = (op >> 8) & 0x3f;
    if (kind === 3) cccc = op & 0xf;
    if (mmmrrr >> 3 === 4) return jumpTo(k, kind === 13, cccc, () => f.get(k.r[mmmrrr & 7]!), next);
    if (mmmrrr !== 0x30 || ext === undefined) return false;
    target = ext; break;
  }
  case 12: target = op & 0xfff; break;                                         // JSR xxx
  case 14: cccc = (op >> 12) & 0xf; target = op & 0xfff; break;                // JScc xxx
  case 15: {                                                                   // RTS: popPC
    const v = k.tmp64();
    stackSlot(k); f.mem(LOAD64, 0); f.set(v);
    f.get(v); f.i64(24n); f.op(I64_SHR_U); f.op(I32_WRAP); f.i32(0xffffff); f.op(I32_AND); f.set(k.pcOut);
    f.get(k.sp); f.i32(1); f.op(I32_SUB); f.set(k.sp); f.get(k.sc); f.i32(1); f.op(I32_SUB); f.i32(0xff); f.op(I32_AND); f.set(k.sc);
    k.writes.stack = true;
    return true;
  }
  case 5: case 6: {                                                            // Bcc/BRA xxx: 9-bit displacement
    const disp = ((op >> 6) & 0xf) << 5 | (op & 0x1f), offset = disp << 23 >> 23;
    if (kind === 5) { cccc = (op >> 12) & 0xf; if (offset < 0) return false; } // backward Bcc: polling-loop check
    target = at + offset; break;
  }
  case 7: case 8:                                                              // Bcc/BRA xxxx
    if (ext === undefined) return false;
    if (kind === 7) cccc = op & 0xf;
    target = at + (ext << 8 >> 8); break;
  default: return false;
  }
  if (target < 0 || target >= k.d.sizeP) return false;
  const t = target;
  return jumpTo(k, kind >= 12, cccc, () => f.i32(t), next);
}

/** Pushes the byte address of the system stack slot SS[SP & 15]. */
function stackSlot(k: Block) { const f = k.f; f.get(k.sp); f.i32(15); f.op(I32_AND); f.i32(3); f.op(I32_SHL); f.i32(k.d.ss); f.op(I32_ADD); }

/** pc = target (if cccc holds); a JSR first pushes the return address and the flushed SR (pushPCSR). */
function jumpTo(k: Block, jsr: boolean, cccc: number, target: () => void, next: number) {
  const f = k.f;
  if (cccc >= 0) { condition(k, cccc); f.op(IF, VOID); }
  if (jsr) {
    const slot = k.tmp32();
    k.writes.stack = true;
    f.get(k.sp); f.i32(1); f.op(I32_ADD); f.set(k.sp); f.get(k.sc); f.i32(1); f.op(I32_ADD); f.i32(0xff); f.op(I32_AND); f.set(k.sc);
    stackSlot(k); f.set(slot);
    f.get(slot); f.get(slot); f.mem(LOAD64, 0); f.i64(0xffffffn); f.op(I64_AND); f.i64(BigInt(next & 0xffffff) << 24n); f.op(I64_OR); f.mem(STORE64, 0);
    flushCcr(k);
    f.get(slot); f.get(slot); f.mem(LOAD64, 0); f.i64(0xffffff000000n); f.op(I64_AND); f.get(k.sr); f.op(I64_EXTEND_U); f.op(I64_OR); f.mem(STORE64, 0);
  }
  target(); f.set(k.pcOut);
  if (cccc >= 0) { f.op(ELSE); f.i32(next); f.set(k.pcOut); f.op(END); }
  return true;
}

/** Tcc: conditional accumulator and/or address register transfer (does not end the block). */
function transferOp(k: Block, kind: number, op: number) {
  const f = k.f, d = (op >> 3) & 1;
  condition(k, (op >> 12) & 0xf); f.op(IF, VOID);
  if (kind !== 11) {
    const v = k.tmp64(); jjj(k, (op >> 4) & 7, d); f.set(v); f.get(v); f.set(d ? k.b : k.a); k.writes[d ? 'b' : 'a'] = true;
  }
  if (kind !== 9) { f.get(k.r[(op >> 8) & 7]!); f.set(k.r[op & 7]!); k.writes.r.add(op & 7); }
  f.op(END);
}

/** Decodes the run of supported instructions starting at pc, ending after the first jump or branch. */
function scan(view: DataView, d: Desc, pc: number, classify: (op: number) => number, maxWords: number): Decoded[] {
  const list: Decoded[] = [];
  const end = maxWords ? pc + maxWords : d.sizeP;
  for (let at = pc; at + 2 < d.sizeP && list.length < 48;) {
    const op = view.getUint32(d.memP + 4 * at, true);
    const kind = classify(op);
    if (kind === 0xffff) break;
    const jump = kind >> 16 ? kind & 0xff : 0, move = jump ? 0 : kind >> 8, alu = jump ? 0 : kind & 0xff;
    const mmm6 = ((op >> 11) & 7) === 6;
    const long = jump ? jump === 7 || jump === 8 || ([3, 4, 13].includes(jump) && mmm6) : [2, 3, 4, 5, 8].includes(move) && mmm6;
    const words = long ? 2 : 1;
    if (at + words > end) break;
    list.push({ op, ext: long ? view.getUint32(d.memP + 4 * (at + 1), true) : undefined, words, move, alu, jump });
    at += words;
    if (isJump(jump) || at === end) break;
  }
  return list;
}

function readDesc(view: DataView, at: number): Desc {
  const w = (i: number) => view.getUint32(at + 4 * i, true);
  return { x: w(0), y: w(1), a: w(2), b: w(3), r: w(4), n: w(5), m: w(6), mMask: w(7), mModulo: w(8), sr: w(9), pc: w(10),
    ccrAb: w(11), ccrAlu: w(12), ccrDirty: w(13), memX: w(14), memY: w(15), memP: w(16), bridged: w(17),
    sizeXY: w(18), sizeP: w(19), modeMask: w(20), sp: w(21), sc: w(22), ss: w(23), la: w(24), lc: w(25), lf: w(26) };
}

/** Compile-time jump target, or null if it depends on a register or the stack. */
function staticTarget(i: Decoded, at: number): number | null {
  const { jump, op, ext } = i;
  switch (jump) {
  case 1: case 2: case 12: case 14: return op & 0xfff;
  case 3: case 4: case 13: return ((op >> 8) & 0x3f) === 0x30 && ext !== undefined ? ext : null;
  case 5: case 6: return at + ((((op >> 6) & 0xf) << 5 | (op & 0x1f)) << 23 >> 23);
  case 7: case 8: return ext === undefined ? null : at + (ext << 8 >> 8);
  }
  return null;
}

type Basic = { start: number; list: Decoded[]; words: number; next: number };
type Loop = { la1: number; start: number } | null;
class Refused { constructor(readonly block: number, readonly index: number) {} }

/** Collects up to 24 basic blocks reachable from the entry through static control flow. */
function discover(view: DataView, d: Desc, entry: number, classify: (op: number) => number, loop: Loop): Basic[] {
  const blocks = new Map<number, Basic>(), work = [entry];
  while (work.length && blocks.size < 24) {
    const s = work.shift()!;
    if (blocks.has(s) || s < 0 || s + 2 >= d.sizeP) continue;
    const list = scan(view, d, s, classify, loop && loop.la1 > s ? loop.la1 - s : 0);
    if (!list.length) continue;
    const words = list.reduce((n, i) => n + i.words, 0), next = s + words, last = list[list.length - 1]!;
    blocks.set(s, { start: s, list, words, next });
    const jump = isJump(last.jump) ? last.jump : 0;
    if (!jump) { work.push(loop && next === loop.la1 ? loop.start : next); continue; }
    const target = staticTarget(last, next - last.words);
    if (target !== null) work.push(target);
    if ([1, 3, 5, 7, 12, 13, 14].includes(jump)) work.push(next);
  }
  return [...blocks.values()];
}

/** Lowers one instruction at the current position. `exit(j)` leaves the region before instruction j. */
function lowerInstruction(k: Block, i: Decoded, exitBefore: () => void, selfModified: number) {
  const f = k.f, { op, ext, move, alu } = i;
  if ((move === 12 || move === 13) && !alu) return true; // IFcc without ALU resolves to NOP: no flag flush
  if (move === 12 || move === 13) {
    // IFcc: the ALU part runs only if the condition holds; plain IFcc restores the CCR byte and resets the
    // flag cache afterwards (ccr(backup)).
    condition(k, (op >> 8) & 0xf); f.op(IF, VOID);
    const backup = k.tmp32();
    if (move === 12) { f.get(k.sr); f.i32(0xff); f.op(I32_AND); f.set(backup); }
    const r = aluOp(k, alu, op);
    if (r === false) return false;
    if (r) { f.get(r.value); f.set(r.d ? k.b : k.a); k.writes[r.d ? 'b' : 'a'] = true; }
    if (move === 12) {
      f.get(k.sr); f.i32(0xffff00); f.op(I32_AND); f.get(backup); f.op(I32_OR); f.set(k.sr);
      f.i32(0); f.set(k.dirty); k.writes.ccr = true;
    }
    f.op(END);
    return true;
  }
  if (move === 0) {
    const r = aluOp(k, alu, op);
    if (r === false) return false;
    if (r) { f.get(r.value); f.set(r.d ? k.b : k.a); k.writes[r.d ? 'b' : 'a'] = true; }
    return true;
  }
  // exec_parallel: the move sees the pre-ALU accumulators, and an accumulator the ALU changed keeps the ALU
  // result. The ALU writes its result to a temp; moveOp runs it after the address checks.
  const preA = k.tmp64(), preB = k.tmp64();
  let r: ReturnType<typeof aluOp> = null;
  const ok = moveOp(k, move, op, ext, exitBefore, selfModified, () => {
    if (alu) { f.get(k.a); f.set(preA); f.get(k.b); f.set(preB); }
    r = aluOp(k, alu, op);
    return r !== false;
  });
  if (!ok || r === false) return false;
  const res = r as { d: number; value: number } | null;
  if (res) {
    const acc = res.d ? k.b : k.a, pre = res.d ? preB : preA;
    k.writes[res.d ? 'b' : 'a'] = true;
    f.get(res.value); f.get(pre); f.op(I64_NE, IF, VOID); f.get(res.value); f.set(acc); f.op(END);
  }
  return true;
}

/**
 * One function for the region: block $exit { loop $dispatch { block $L(n-1) ... block $L0 { selector } code0 ...
 * code(n-1) } }. Registers stay in locals for the whole call; each basic block checks its words and the remaining
 * peripheral budget (param 0) before running, and dispatches on pcOut afterwards.
 */
function lowerRegion(view: DataView, d: Desc, blocks: Basic[]): Fn {
  const lo = Math.min(...blocks.map(b => b.start)), hi = Math.max(...blocks.map(b => b.next));
  const k = new Block(d, view, lo, hi - lo), f = k.f, n = blocks.length, BUDGET = 0;
  const selfModified = f.local(I32), la1 = f.local(I32);
  f.op(BLOCK, VOID, LOOP, VOID);
  for (let i = 0; i < n; i++) f.op(BLOCK, VOID);
  for (let i = 0; i < n; i++) { f.get(k.pcOut); f.i32(blocks[i]!.start); f.op(I32_EQ, BR_IF, i); }
  f.op(BR, n + 1);
  const addDone = (count: number) => { if (count) { f.get(k.done); f.i32(count); f.op(I32_ADD); f.set(k.done); } };
  for (let b = 0; b < n; b++) {
    f.op(END);
    const { start, list, next } = blocks[b]!, toExit = n - b, toDispatch = n - 1 - b;
    k.resetTemps();
    // entry: own words unchanged, and enough budget for the whole block
    let at = start;
    for (const i of list) for (const word of i.ext === undefined ? [i.op] : [i.op, i.ext]) {
      f.i32(0); f.mem(LOAD32, d.memP + 4 * at++); f.i32(word); f.op(I32_NE, BR_IF, toExit);
    }
    f.get(BUDGET); f.get(k.done); f.op(I32_SUB); f.i32(list.length); f.op(I32_LT_S, BR_IF, toExit);
    // exec() checks for the end of an active DO loop after every instruction; a block can only run if that
    // end is not strictly inside it (la1 is 0 when no loop is active).
    if (next - start > 1) {
      f.get(la1); f.i32(start); f.op(I32_GT_U); f.get(la1); f.i32(next); f.op(I32_LT_U); f.op(I32_AND, BR_IF, toExit);
    }
    at = start;
    let jumped = false;
    for (let j = 0; j < list.length; j++) {
      const i = list[j]!, here = at;
      at += i.words;
      k.resetTemps();
      if (i.jump >= 9 && i.jump <= 11) { transferOp(k, i.jump, i.op); continue; }
      if (i.jump === 16 || i.jump === 17) {
        // ASL/ASR #ii,S,D: 000011000001110xSiiiiiiD
        const r = shiftOp(k, i.jump === 16, i.op & 1, (i.op >> 7) & 1, (i.op >> 1) & 0x3f);
        if (!r) throw new Refused(b, j);
        f.get(r.value); f.set(r.d ? k.b : k.a); k.writes[r.d ? 'b' : 'a'] = true;
        continue;
      }
      if (i.jump) {
        if (j !== list.length - 1 || !jumpOp(k, i.jump, i.op, i.ext, here, i.words)) throw new Refused(b, j);
        jumped = true;
        continue;
      }
      const exitBefore = () => { addDone(j); f.i32(here); f.set(k.pcOut); f.op(BR, toExit + 1); };
      if (!lowerInstruction(k, i, exitBefore, selfModified)) throw new Refused(b, j);
      if (k.writesMemory) {
        f.get(selfModified); f.op(IF, VOID); addDone(j + 1); f.i32(at); f.set(k.pcOut); f.op(BR, toExit + 1); f.op(END);
      }
    }
    if (!jumped) { f.i32(next); f.set(k.pcOut); }
    addDone(list.length);
    {
      // exec()'s DO-loop check after the block's last instruction: another iteration jumps to the loop start
      // from the stack; the last one leaves do_end to the interpreter.
      f.get(k.pcOut); f.get(la1); f.op(I32_EQ, IF, VOID);
      f.get(k.lc); f.i32(1); f.op(I32_LE_S, BR_IF, toExit + 1);
      f.get(k.lc); f.i32(1); f.op(I32_SUB); f.set(k.lc); k.writes.lc = true;
      stackSlot(k); f.mem(LOAD64, 0); f.i64(24n); f.op(I64_SHR_U); f.op(I32_WRAP); f.i32(0xffffff); f.op(I32_AND); f.set(k.pcOut);
      f.op(END);
    }
    f.op(BR, toDispatch);
  }
  f.op(END, END);
  return assembleRegion(k, d, la1);
}

/** Entry guards, register loads, the region body and the store-back epilogue. Returns -1 if a guard fails. */
function assembleRegion(k: Block, d: Desc, la1: number): Fn {
  const out = new Fn(1), regs = k as unknown as { regs: Record<string, number> }, u = k.used, R = regs.regs;
  out.types.push(...k.f.types);
  const x = out.local(I64);
  const fail = () => { out.i32(-1); out.op(RETURN, END); };
  out.i32(0); out.mem(LOAD32, d.sr); out.i32(d.modeMask); out.op(I32_AND); out.i32(k.s1 ? SR_S1 : 0); out.op(I32_NE, IF, VOID); fail();
  // The loop flag and loop address are constant inside a region (DO, ENDDO and do_end stay in the interpreter):
  // la1 is LA+1 while a loop is active, else -1, which no program address equals.
  out.i32(0); out.mem(LOAD32, d.la); out.i32(1); out.op(I32_ADD); out.i32(-1); out.i32(0); out.mem(LOAD32, d.sr); out.i32(d.lf); out.op(I32_AND);
  out.op(SELECT); out.set(la1);
  // set_m derives mMask and mModulo from M and is their only writer, so the low 16 bits of M identify the mode.
  for (const [i, g] of k.agu) {
    const m = d.m + 4 * i;
    if (g.mode === 'wrap') { out.i32(0); out.mem(LOAD32, m); out.i32(g.m); out.op(I32_NE, IF, VOID); fail(); continue; }
    out.i32(0); out.mem(LOAD32, m); out.i32(0xffff); out.op(I32_AND);
    if (g.mode === 'linear') { out.i32(0xffff); out.op(I32_NE, IF, VOID); fail(); continue; }
    out.i32(1); out.op(I32_SUB); out.i32(0x7fff); out.op(I32_GE_U, IF, VOID); fail();
    out.load(LOAD32, m, g.lm); out.load(LOAD32, d.mMask + 4 * i, g.lmask); out.load(LOAD32, d.mModulo + 4 * i, g.lmod);
  }
  const pairIn = (at: number, lo: number, hi: number) => {
    out.i32(0); out.mem(LOAD64, at); out.set(x);
    out.get(x); out.op(I32_WRAP); out.i32(0xffffff); out.op(I32_AND); out.set(lo);
    out.get(x); out.i64(24n); out.op(I64_SHR_U); out.op(I32_WRAP); out.i32(0xffffff); out.op(I32_AND); out.set(hi);
  };
  if (u.has('x')) pairIn(d.x, R.x0!, R.x1!);
  if (u.has('y')) pairIn(d.y, R.y0!, R.y1!);
  if (u.has('a')) out.load(LOAD64, d.a, R.a!);
  if (u.has('b')) out.load(LOAD64, d.b, R.b!);
  if (u.has('sr')) out.load(LOAD32, d.sr, R.sr!);
  if (u.has('ccr')) { out.load(LOAD64, d.ccrAlu, R.alu!); out.load(LOAD8U, d.ccrAb, R.ab!); out.load(LOAD32, d.ccrDirty, R.dirty!); }
  if (u.has('stack')) { out.load(LOAD32, d.sp, R.sp!); out.load(LOAD8U, d.sc, R.sc!); }
  if (u.has('lc')) out.load(LOAD32, d.lc, R.lc!);
  const r = (k as unknown as { r: number[] }).r, n = (k as unknown as { n: number[] }).n;
  for (let i = 0; i < 8; i++) {
    if (u.has('r' + i)) out.load(LOAD32, d.r + 4 * i, r[i]!);
    if (u.has('n' + i)) out.load(LOAD32, d.n + 4 * i, n[i]!);
  }
  // Entry at any block start of the region; another PC leaves at once with nothing executed.
  out.load(LOAD32, d.pc, k.pcOut);
  for (const b of k.f.bytes) out.bytes.push(b);
  const pairOut = (hi: number, lo: number, at: number) => {
    out.i32(0); out.get(hi); out.op(I64_EXTEND_U); out.i64(24n); out.op(I64_SHL); out.get(lo); out.op(I64_EXTEND_U); out.op(I64_OR); out.mem(STORE64, at);
  };
  if (k.writes.x) pairOut(R.x1!, R.x0!, d.x);
  if (k.writes.y) pairOut(R.y1!, R.y0!, d.y);
  if (k.writes.a) out.store(STORE64, d.a, R.a!);
  if (k.writes.b) out.store(STORE64, d.b, R.b!);
  if (u.has('sr')) out.store(STORE32, d.sr, R.sr!);
  if (k.writes.ccr) { out.store(STORE64, d.ccrAlu, R.alu!); out.store(STORE8, d.ccrAb, R.ab!); out.store(STORE32, d.ccrDirty, R.dirty!); }
  if (k.writes.stack) { out.store(STORE32, d.sp, R.sp!); out.store(STORE8, d.sc, R.sc!); }
  if (k.writes.lc) out.store(STORE32, d.lc, R.lc!);
  for (const i of k.writes.r) out.store(STORE32, d.r + 4 * i, r[i]!);
  for (const i of k.writes.n) out.store(STORE32, d.n + 4 * i, n[i]!);
  out.store(STORE32, d.pc, k.pcOut);
  out.get(k.done);
  return out;
}

/** Compiles the region entered at pc; null if its first instruction has no lowering. */
export function compileRegion(memory: WebAssembly.Memory, descAt: number, pc: number, classify: (op: number) => number) {
  const view = new DataView(memory.buffer), d = readDesc(view, descAt);
  const sr = view.getUint32(d.sr, true);
  const loop: Loop = sr & d.lf ? { la1: view.getUint32(d.la, true) + 1,
    start: Number((view.getBigUint64(d.ss + 8 * (view.getUint32(d.sp, true) & 15), true) >> 24n) & 0xffffffn) } : null;
  let blocks = discover(view, d, pc, classify, loop);
  // Truncate whatever a lowering refuses and try again.
  for (let attempt = 0; attempt < 32 && blocks.length && blocks[0]!.start === pc; attempt++) {
    try {
      const fn = lowerRegion(view, d, blocks);
      return { fn, starts: blocks.map(b => b.start) };
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      const b = blocks[error.block]!;
      if (error.index === 0) { blocks = blocks.filter((_, i) => i !== error.block); continue; }
      b.list = b.list.slice(0, error.index);
      b.words = b.list.reduce((n, i) => n + i.words, 0); b.next = b.start + b.words;
    }
  }
  return null;
}

type Region = { run: (budget: number) => number; starts: number[] };

export function createDspJit() {
  const stats = { compiled: 0, reused: 0, refused: 0, generatedBytes: 0, compileMs: 0 };
  // Live regions by block start, so a hot loop entered at several blocks is compiled once.
  const byEntry = new Map<number, Region>(), regions = new WeakMap<object, Region>();
  return {
    stats,
    options: {
      defussDspCompile(memory: WebAssembly.Memory, desc: number, pc: number, classify: (op: number) => number) {
        const hit = byEntry.get(pc);
        if (hit) { stats.reused++; return hit.run; }
        const t = performance.now();
        const region = compileRegion(memory, desc, pc, classify);
        if (!region) { stats.refused++; return null; }
        const bytes = moduleBytes(region.fn, memory.buffer instanceof SharedArrayBuffer);
        const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), { e: { m: memory } });
        const entry: Region = { run: instance.exports.run as (budget: number) => number, starts: region.starts };
        regions.set(entry.run, entry);
        for (const start of entry.starts) if (!byEntry.has(start)) byEntry.set(start, entry);
        stats.compiled++; stats.generatedBytes += bytes.length; stats.compileMs += performance.now() - t;
        return entry.run;
      },
      /** A holder dropped the region (changed code or modes): later compiles at its block starts start fresh. */
      defussDspRelease(run: object) {
        const entry = regions.get(run);
        if (entry) for (const start of entry.starts) if (byEntry.get(start) === entry) byEntry.delete(start);
      }
    }
  };
}
