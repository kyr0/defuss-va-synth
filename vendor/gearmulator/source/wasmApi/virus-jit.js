// Emscripten JS library. Each cache entry is a guest instruction specialized by
// its exact 24-bit encoding. Only compilation crosses into JavaScript. The DSP
// calls the resulting Wasm function via its existing table and shares its heap.
addToLibrary({
  $virusTranslations: 'new Map()',
  $virusMetrics: '({ bytes:0, compileMs:0 })',
  va_virus_module_metric__deps: ['$virusTranslations','$virusMetrics'],
  va_virus_module_metric: kind => kind === 0 ? virusTranslations.size : kind === 5 ? virusMetrics.bytes : virusMetrics.compileMs,
  va_virus_compile__deps: ['$virusTranslations', '$addFunction', '$virusMetrics'],
  va_virus_compile: (op, pc, r, n, x, y, a, b) => {
    const parallel = op >= 0x100000 || (op & 0xfe4000) === 0x080000;
    const multiply = parallel && (op & 0x81) === 0x80;
    // The independently decoded parallel move runs in the device core. Its
    // bits do not affect a multiply's machine code.
    const key = multiply ? 0x1000000 + (op & 255) : op;
    if (virusTranslations.has(key)) return virusTranslations.get(key);
    if (virusTranslations.size >= 4096) return 0;
    const unsigned = value => {
      const bytes = [];
      do {
        const low = value & 127;
        value >>>= 7;
        bytes.push(low | (value ? 128 : 0));
      } while (value);
      return bytes;
    };
    const signed = value => {
      const bytes = [];
      for (;;) {
        const low = value & 127;
        value >>= 7;
        if ((value === 0 && !(low & 64)) || (value === -1 && (low & 64))) {
          bytes.push(low);
          return bytes;
        }
        bytes.push(low | 128);
      }
    };
    const section = (id, payload) => [id, ...unsigned(payload.length), ...payload];
    const code = [];
    const base = () => code.push(0x20, 0); // local.get register-file address
    const literal = value => code.push(0x41, ...signed(value)); // i32.const
    const store = (kind, align, offset) => code.push(kind, align, ...unsigned(offset));
    const i32store = offset => store(0x36, 2, offset);
    const offsetOf = id => {
      if (id >= 16) return (id < 24 ? r : n) + 4 * (id & 7);
      if (id < 8) return (id < 6 ? x : y) + 3 * (id & 1);
      const accum = id & 1 ? b : a;
      return accum + (id < 10 ? 0 : id < 12 ? 6 : 3);
    };
    // Read the byte-packed 24-bit halves of each 48/56-bit register. Local 2
    // stages the whole source before either store, including overlapping moves.
    const read = id => {
      base();
      if (id === 10 || id === 11) {
        code.push(0x2c, 0, ...unsigned(offsetOf(id))); // i32.load8_s
      } else {
        code.push(0x28, 0, ...unsigned(offsetOf(id))); // i32.load
      }
      literal(0xffffff);
      code.push(0x71);
    };
    const write = id => {
      const off = offsetOf(id);
      code.push(0x21, 2); // local.set temporary
      base(); code.push(0x20, 2);
      if (id >= 16) return i32store(off);
      if (id === 10 || id === 11) return store(0x3a, 0, off);
      store(0x3b, 0, off); // lower 16 bits
      base(); code.push(0x20, 2); literal(16); code.push(0x76);
      store(0x3a, 0, off + 2);
    };
    const rawReg = id => id >= 4 && id !== 14 && id !== 15;
    if (multiply) {
      // MPY/MAC +/-Q,Q,D, fractional 24 x 24 with a 56-bit accumulator.
      // Return the untruncated result so the board can apply its SR mode and
      // execute the parallel move with the pre-ALU registers still latched.
      const pairs = [[4,4],[6,6],[5,4],[7,6],[4,7],[6,4],[5,6],[7,5]];
      for (const id of pairs[(op >> 4) & 7]) {
        base(); code.push(0x28,0,...unsigned(offsetOf(id)));
        literal(8); code.push(0x74); literal(8); code.push(0x75, 0xac); // sext24, i64.extend_i32_s
      }
      code.push(0x7e, 0x42, 1, 0x86); // multiply; fractional shift
      if (op & 4) code.push(0x42, 0x7f, 0x7e);
      if (op & 2) {
        base(); code.push(0x29,3,...unsigned(op & 8 ? b : a));
        code.push(0x42,8,0x86, 0x42,8,0x87, 0x7c); // sext56, add
      }
    } else if (op === 0 || op === 0x200000) {
      // FETCH already advanced the PC.
    } else if ((op & 0xfff000) === 0x0c0000) {
      base(); literal(op & 4095); i32store(pc);
    } else if ((op & 0xfffc20) === 0x050c00) {
      const offset = ((op >>> 1) & 0x1e0) | (op & 31);
      base(); code.push(0x20, 1); literal(offset & 256 ? offset - 512 : offset);
      code.push(0x6a); i32store(pc);
    } else if ((op & 0xe000ff) === 0x200000 && (op >>> 16 & 31) >= 4) {
      const id = op >>> 16 & 31;
      if (!rawReg(id)) return 0;
      const imm = op >>> 8 & 255;
      literal(id < 8 ? imm << 16 : imm);
      write(id);
    } else if ((op & 0xfc00ff) === 0x200000) {
      const src = op >>> 13 & 31, dst = op >>> 8 & 31;
      if (!rawReg(src) || !rawReg(dst)) return 0;
      read(src); write(dst);
    } else return 0;
    // (i32 registerFile, i32 instructionPC) -> void, one i32 scratch local.
    const body = [1, 1, 0x7f, ...code, 0x0b];
    const bytes = [0,97,115,109,1,0,0,0,
      ...section(1, [1,0x60,2,0x7f,0x7f,...(multiply ? [1,0x7e] : [0])]),
      ...section(2, [1,1,101,1,109,2,0,0]), // import e.m, memory min 0
      ...section(3, [1,0]),
      ...section(7, [1,1,102,0,0]),
      ...section(10, [1,...unsigned(body.length),...body])];
    const start = performance.now();
    const instance = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(bytes)), {e:{m:wasmMemory}});
    const fn = addFunction(instance.exports.f, multiply ? 'jii' : 'vii');
    virusMetrics.compileMs += performance.now() - start;
    virusMetrics.bytes += bytes.length;
    virusTranslations.set(key, fn);
    return fn;
  }
});
