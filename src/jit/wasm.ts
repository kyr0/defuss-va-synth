/** Small Wasm binary encoder for straight-line, void ESP sample functions. */
export function unsigned(value: number): number[] {
  const out: number[] = [];
  value >>>= 0;
  do {
    const part = value & 127;
    value >>>= 7;
    out.push(value ? part | 128 : part);
  } while (value);
  return out;
}
/** Growable byte buffer. VERIFIED: plain number arrays boxed every byte and the builder rendered the JP score 5 to 8% slower. */
class Bytes {
  data: Uint8Array; length = 0;
  constructor(capacity = 1024) { this.data = new Uint8Array(capacity); }
  reserve(n:number) {
    if (this.length + n <= this.data.length) return;
    const grown = new Uint8Array(Math.max(2 * this.data.length, this.length + n));
    grown.set(this.data.subarray(0, this.length)); this.data = grown;
  }
  byte(b:number) { this.reserve(1); this.data[this.length++] = b; }
  unsigned(value:number) {
    this.reserve(5); value >>>= 0;
    while (value >= 128) { this.data[this.length++] = (value & 127) | 128; value >>>= 7; }
    this.data[this.length++] = value;
  }
  signed(value:number) {
    this.reserve(5); value |= 0;
    for (;;) {
      const part = value & 127;
      value >>= 7;
      if ((value === 0 && !(part & 64)) || (value === -1 && (part & 64))) { this.data[this.length++] = part; return; }
      this.data[this.length++] = part | 128;
    }
  }
  append(bytes:ArrayLike<number>) { this.reserve(bytes.length); this.data.set(bytes, this.length); this.length += bytes.length; }
  view() { return this.data.subarray(0, this.length); }
}

export class Body {
  // A 384-cycle ESP frame body is about 50 KB.
  readonly out = new Bytes(1 << 16);
  locals = 0;
  local() { return this.locals++; }
  constant(value: number) { this.out.byte(0x41); this.out.signed(value); }
  get(local: number) { this.out.byte(0x20); this.out.unsigned(local); }
  set(local: number) { this.out.byte(0x21); this.out.unsigned(local); }
  tee(local: number) { this.out.byte(0x22); this.out.unsigned(local); }
  op(...ops: number[]) { for (const op of ops) this.out.byte(op); }
  memory(op: number, offset = 0, alignment = 2) { this.out.byte(op); this.out.byte(alignment); this.out.unsigned(offset); }
  load(address: number, op = 0x28, align = 2) { this.constant(0); this.memory(op,address,align); }
  save(address: number, local: number, op = 0x36, align = 2) { this.constant(0); this.get(local); this.memory(op,address,align); }
  assign(local: number, address: number, op = 0x28, align = 2) { this.load(address,op,align); this.set(local); }
  /** Sign-extend a value in the low bits of an i32. */
  sign(bits: number) { this.constant(32 - bits); this.op(0x74); this.constant(32 - bits); this.op(0x75); }
  /** Direct call to function `index` of the same module. */
  call(index: number) { this.out.byte(0x10); this.out.unsigned(index); }
}

/**
 * Module importing memory e.m and eramTick(eram*,control,pc) e.t as function 0. Each body is a void function
 * numbered from 1 in order; the last one is exported as run.
 */
export function build(shared: boolean, bodies: Body[]): Uint8Array<ArrayBuffer> {
  const code = new Bytes(bodies.reduce((n, body) => n + body.out.length + 16, 16));
  code.unsigned(bodies.length);
  for (const body of bodies) {
    const head = new Bytes(); head.byte(1); head.unsigned(body.locals); head.byte(0x7f);
    code.unsigned(head.length + body.out.length + 1); code.append(head.view()); code.append(body.out.view()); code.byte(0x0b);
  }
  const out = new Bytes(code.length + 128);
  const section = (id: number, content: ArrayLike<number>) => { out.byte(id); out.unsigned(content.length); out.append(content); };
  out.append([0,97,115,109,1,0,0,0]);
  section(1,[2,0x60,3,0x7f,0x7f,0x7f,0,0x60,0,0]);
  section(2,[2,1,101,1,109,2,...(shared ? [3,0,...unsigned(65536)] : [0,0]),1,101,1,116,0,0]);
  section(3,[...unsigned(bodies.length),...bodies.map(()=>1)]);
  section(7,[1,3,114,117,110,0,...unsigned(bodies.length)]);
  section(10,code.view());
  return out.data.slice(0, out.length);
}

const dispatchModules=new Map<number,WebAssembly.Module>();
export function dispatch(functions:(()=>void)[]) {
  const count=functions.length;
  let module=dispatchModules.get(count);
  if(!module){
    const imports=[count];
    const body=[0];
    for(let i=0;i<count;i++){
      imports.push(1,101,1,65+i,0,0);
      body.push(0x10,i);
    }
    body.push(0x0b);
    const bytes=Uint8Array.from([0,97,115,109,1,0,0,0,1,4,1,0x60,0,0,2,...unsigned(imports.length),...imports,
      3,2,1,0,7,7,1,3,114,117,110,0,count,10,...unsigned(body.length+2),1,...unsigned(body.length),...body]);
    module=new WebAssembly.Module(bytes);dispatchModules.set(count,module);
  }
  const imports:Record<string,()=>void>={};
  functions.forEach((f,i)=>{imports[String.fromCharCode(65+i)]=f;});
  return new WebAssembly.Instance(module,{e:imports}).exports.run as ()=>void;
}
