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
function pushUnsigned(out:number[],value:number) {
  value >>>= 0;
  while(value>=128){out.push((value&127)|128);value>>>=7;}
  out.push(value);
}
function pushSigned(out:number[],value:number) {
  value |= 0;
  for (;;) {
    const part=value&127;
    value>>=7;
    if((value===0 && !(part&64)) || (value===-1 && (part&64))){out.push(part);return;}
    out.push(part|128);
  }
}

export class Body {
  readonly bytes: number[] = [];
  locals = 0;
  local() { return this.locals++; }
  constant(value: number) { this.bytes.push(0x41); pushSigned(this.bytes,value); }
  get(local: number) { this.bytes.push(0x20); pushUnsigned(this.bytes,local); }
  set(local: number) { this.bytes.push(0x21); pushUnsigned(this.bytes,local); }
  op(...ops: number[]) { this.bytes.push(...ops); }
  memory(op: number, offset = 0, alignment = 2) { this.bytes.push(op,alignment); pushUnsigned(this.bytes,offset); }
  load(address: number, op = 0x28, align = 2) { this.constant(0); this.memory(op,address,align); }
  save(address: number, local: number, op = 0x36, align = 2) { this.constant(0); this.get(local); this.memory(op,address,align); }
  assign(local: number, address: number, op = 0x28, align = 2) { this.load(address,op,align); this.set(local); }
  /** Sign-extend a value in the low bits of an i32. */
  sign(bits: number) { this.constant(32 - bits); this.op(0x74); this.constant(32 - bits); this.op(0x75); }
  /** Direct call to function `index` of the same module. */
  call(index: number) { this.bytes.push(0x10); pushUnsigned(this.bytes,index); }
}

/**
 * Module importing memory e.m and eramTick(eram*,control,pc) e.t as function 0. Each body is a void function
 * numbered from 1 in order; the last one is exported as run.
 */
export function build(shared: boolean, bodies: Body[]): Uint8Array<ArrayBuffer> {
  const section = (id: number, content: number[]) => [id, ...unsigned(content.length)].concat(content);
  const types = section(1,[2,0x60,3,0x7f,0x7f,0x7f,0,0x60,0,0]);
  const memType = shared ? [3,0,...unsigned(65536)] : [0,0];
  const imports = section(2,[2,1,101,1,109,2,...memType,1,101,1,116,0,0]);
  const functions = section(3,[...unsigned(bodies.length),...bodies.map(()=>1)]);
  const exports = section(7,[1,3,114,117,110,0,...unsigned(bodies.length)]);
  const code: number[] = unsigned(bodies.length);
  for (const body of bodies) {
    const instructions = [1,...unsigned(body.locals),0x7f].concat(body.bytes,[0x0b]);
    code.push(...unsigned(instructions.length));
    for (const byte of instructions) code.push(byte);
  }
  return Uint8Array.from([0,97,115,109,1,0,0,0].concat(types,imports,functions,exports,section(10,code)));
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
