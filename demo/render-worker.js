// src/transport/events.ts
function secondsToFrames(events, sampleRate, contextOffset = 0) {
  return events.map(({ time, bytes }) => {
    const absolute = Math.round(time * sampleRate);
    if (!Number.isFinite(time) || time < 0 || !Number.isSafeInteger(absolute)) throw new RangeError("Invalid event time");
    return { frame: Math.max(0, absolute - contextOffset), bytes };
  });
}
var before = (a, b) => a.frame < b.frame || a.frame === b.frame && a.order < b.order;
var channelLength = (status) => (status & 224) === 192 ? 2 : 3;
function checkPacket(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new RangeError("Expected a complete MIDI packet");
  const status = bytes[0];
  if (status === 240) {
    if (bytes.length < 2 || bytes[bytes.length - 1] !== 247) throw new RangeError("Unterminated SysEx");
  } else if (status < 128 || status >= 240 || bytes.length !== channelLength(status)) {
    throw new RangeError("Expected a complete channel-voice message or SysEx");
  }
  const end = bytes.length - (status === 240 ? 1 : 0);
  for (let i = 1; i < end; i++) if (bytes[i] >= 128) throw new RangeError("Status byte inside MIDI data");
}
var FrameQueue = class {
  constructor(capacity = 8192, byteCapacity = 1024 * 1024) {
    this.capacity = capacity;
    this.byteCapacity = byteCapacity;
  }
  capacity;
  byteCapacity;
  heap = [];
  sequence = 0;
  queuedBytes = 0;
  lateEvents = 0;
  droppedBatches = 0;
  get size() {
    return this.heap.length;
  }
  get nextFrame() {
    return this.heap[0]?.frame ?? Infinity;
  }
  schedule(batch) {
    let total = this.queuedBytes;
    try {
      if (!Array.isArray(batch) || this.size + batch.length > this.capacity) throw new RangeError("MIDI event queue full");
      for (const { frame, bytes } of batch) {
        if (!Number.isSafeInteger(frame) || frame < 0) throw new RangeError("Invalid event frame");
        if (total + bytes.length > this.byteCapacity) throw new RangeError("MIDI byte queue full");
        checkPacket(bytes);
        total += bytes.length;
      }
    } catch (error) {
      this.droppedBatches++;
      throw error;
    }
    for (const event of batch) {
      const entry = { frame: event.frame, bytes: Uint8Array.from(event.bytes), order: this.sequence++ };
      let at = this.heap.length;
      while (at > 0) {
        const parent = at - 1 >>> 1;
        if (!before(entry, this.heap[parent])) break;
        this.heap[at] = this.heap[parent];
        at = parent;
      }
      this.heap[at] = entry;
    }
    this.queuedBytes = total;
  }
  takeDue(frame) {
    const first = this.heap[0];
    if (!first || first.frame > frame) return void 0;
    if (first.frame < frame) this.lateEvents++;
    this.queuedBytes -= first.bytes.length;
    const tail = this.heap.pop();
    if (this.heap.length) {
      let at = 0;
      while (at * 2 + 1 < this.size) {
        let child = at * 2 + 1;
        if (child + 1 < this.size && before(this.heap[child + 1], this.heap[child])) child++;
        if (!before(this.heap[child], tail)) break;
        this.heap[at] = this.heap[child];
        at = child;
      }
      this.heap[at] = tail;
    } else this.sequence = 0;
    return first.bytes;
  }
  clear() {
    this.heap.length = 0;
    this.queuedBytes = this.sequence = 0;
  }
};
var MidiStream = class {
  constructor(maxBytes = 1024 * 1024) {
    this.maxBytes = maxBytes;
  }
  maxBytes;
  running = 0;
  pending = [];
  reset() {
    this.running = 0;
    this.pending = [];
  }
  push(bytes, frame, queue) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > this.maxBytes) throw new RangeError("Invalid MIDI stream size");
    let running = this.running;
    let pending = this.pending.slice();
    const batch = [];
    for (const byte of bytes) {
      if (pending[0] === 240) {
        if (byte >= 128 && byte !== 247) throw new RangeError("Unexpected status inside SysEx");
        if (pending.length >= this.maxBytes) throw new RangeError("SysEx too long");
        pending.push(byte);
        if (byte !== 247) continue;
      } else if (byte >= 128) {
        if (byte > 240) throw new RangeError("Unsupported system MIDI status");
        pending = [byte];
        running = byte === 240 ? 0 : byte;
        continue;
      } else {
        if (!pending.length) {
          if (!running) throw new RangeError("MIDI data without running status");
          pending = [running];
        }
        pending.push(byte);
        if (pending.length !== channelLength(pending[0])) continue;
      }
      if (batch.length + queue.size >= queue.capacity) throw new RangeError("MIDI event queue full");
      batch.push({ frame, bytes: Uint8Array.from(pending) });
      pending = [];
    }
    queue.schedule(batch);
    this.running = running;
    this.pending = pending;
  }
};

// src/transport/session.ts
function assetURL(value) {
  const base = new URL(value?.href ?? "./", import.meta.url);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return base;
}
function validatePreroll(frames, rate) {
  if (!Number.isSafeInteger(frames) || frames < 0 || frames > rate * 30) throw new RangeError("prerollFrames must be between zero and thirty seconds at the output sample rate");
  return frames;
}
var Session = class {
  constructor(device, prerollFrames = 0) {
    this.device = device;
    this.prerollFrames = prerollFrames;
    if (!prerollFrames) return;
    const begin = performance.now(), left = new Float32Array(128), right = new Float32Array(128);
    try {
      for (let offset = 0; offset < prerollFrames; offset += 128) device.render(left, right, 0, Math.min(128, prerollFrames - offset));
      this.prerollMs = performance.now() - begin;
    } catch (error) {
      device.close();
      throw error;
    }
  }
  device;
  prerollFrames;
  frame = 0;
  queue = new FrameQueue();
  stream = new MidiStream();
  closed = false;
  prerollMs = 0;
  requireOpen() {
    if (this.closed) throw new Error("Synth is closed");
  }
  schedule(events) {
    this.requireOpen();
    this.queue.schedule(events);
  }
  send(bytes) {
    this.requireOpen();
    this.stream.push(bytes, this.frame, this.queue);
  }
  clear() {
    this.requireOpen();
    this.queue.clear();
    this.stream.reset();
  }
  stats() {
    this.requireOpen();
    return { ...this.device.stats(), prerollFrames: this.prerollFrames, prerollMs: this.prerollMs, frame: this.frame, queuedEvents: this.queue.size, lateEvents: this.queue.lateEvents, droppedBatches: this.queue.droppedBatches };
  }
  renderInto(left, right, length = left.length) {
    this.requireOpen();
    if (!Number.isSafeInteger(length) || length < 0 || left.length < length || right.length < length || !Number.isSafeInteger(this.frame + length)) throw new RangeError("Invalid stereo render range");
    let offset = 0;
    while (offset < length) {
      let due;
      while (due = this.queue.takeDue(this.frame)) this.device.midi(due);
      const count = Math.min(length - offset, this.queue.nextFrame - this.frame, 128);
      this.device.render(left, right, offset, count);
      this.frame += count;
      offset += count;
    }
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.queue.clear();
    this.stream.reset();
    this.device.close();
  }
};

// src/jit/wasm.ts
function unsigned(value) {
  const out = [];
  value >>>= 0;
  do {
    const part = value & 127;
    value >>>= 7;
    out.push(value ? part | 128 : part);
  } while (value);
  return out;
}
function pushUnsigned(out, value) {
  value >>>= 0;
  while (value >= 128) {
    out.push(value & 127 | 128);
    value >>>= 7;
  }
  out.push(value);
}
function pushSigned(out, value) {
  value |= 0;
  for (; ; ) {
    const part = value & 127;
    value >>= 7;
    if (value === 0 && !(part & 64) || value === -1 && part & 64) {
      out.push(part);
      return;
    }
    out.push(part | 128);
  }
}
var Body = class {
  bytes = [];
  locals = 0;
  local() {
    return this.locals++;
  }
  constant(value) {
    this.bytes.push(65);
    pushSigned(this.bytes, value);
  }
  get(local) {
    this.bytes.push(32);
    pushUnsigned(this.bytes, local);
  }
  set(local) {
    this.bytes.push(33);
    pushUnsigned(this.bytes, local);
  }
  op(...ops) {
    this.bytes.push(...ops);
  }
  memory(op, offset = 0, alignment = 2) {
    this.bytes.push(op, alignment);
    pushUnsigned(this.bytes, offset);
  }
  load(address2, op = 40, align = 2) {
    this.constant(0);
    this.memory(op, address2, align);
  }
  save(address2, local, op = 54, align = 2) {
    this.constant(0);
    this.get(local);
    this.memory(op, address2, align);
  }
  assign(local, address2, op = 40, align = 2) {
    this.load(address2, op, align);
    this.set(local);
  }
  /** Sign-extend a value in the low bits of an i32. */
  sign(bits) {
    this.constant(32 - bits);
    this.op(116);
    this.constant(32 - bits);
    this.op(117);
  }
  /** Direct call to function `index` of the same module. */
  call(index) {
    this.bytes.push(16);
    pushUnsigned(this.bytes, index);
  }
};
function build(shared, bodies) {
  const section = (id, content) => [id, ...unsigned(content.length)].concat(content);
  const types = section(1, [2, 96, 3, 127, 127, 127, 0, 96, 0, 0]);
  const memType = shared ? [3, 0, ...unsigned(65536)] : [0, 0];
  const imports = section(2, [2, 1, 101, 1, 109, 2, ...memType, 1, 101, 1, 116, 0, 0]);
  const functions = section(3, [...unsigned(bodies.length), ...bodies.map(() => 1)]);
  const exports = section(7, [1, 3, 114, 117, 110, 0, ...unsigned(bodies.length)]);
  const code = unsigned(bodies.length);
  for (const body of bodies) {
    const instructions = [1, ...unsigned(body.locals), 127].concat(body.bytes, [11]);
    code.push(...unsigned(instructions.length));
    for (const byte of instructions) code.push(byte);
  }
  return Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0].concat(types, imports, functions, exports, section(10, code)));
}
var dispatchModules = /* @__PURE__ */ new Map();
function dispatch(functions) {
  const count = functions.length;
  let module = dispatchModules.get(count);
  if (!module) {
    const imports2 = [count];
    const body = [0];
    for (let i = 0; i < count; i++) {
      imports2.push(1, 101, 1, 65 + i, 0, 0);
      body.push(16, i);
    }
    body.push(11);
    const bytes = Uint8Array.from([
      0,
      97,
      115,
      109,
      1,
      0,
      0,
      0,
      1,
      4,
      1,
      96,
      0,
      0,
      2,
      ...unsigned(imports2.length),
      ...imports2,
      3,
      2,
      1,
      0,
      7,
      7,
      1,
      3,
      114,
      117,
      110,
      0,
      count,
      10,
      ...unsigned(body.length + 2),
      1,
      ...unsigned(body.length),
      ...body
    ]);
    module = new WebAssembly.Module(bytes);
    dispatchModules.set(count, module);
  }
  const imports = {};
  functions.forEach((f, i) => {
    imports[String.fromCharCode(65 + i)] = f;
  });
  return new WebAssembly.Instance(module, { e: imports }).exports.run;
}

// src/jit/esp.ts
var LT = 72;
var GE = 78;
var SELECT = 27;
var ADD = 106;
var SUB = 107;
var MUL = 108;
var AND = 113;
var OR = 114;
var XOR = 115;
var SHL = 116;
var SHR = 117;
var CYCLES = 384;
var REPLACES_IRAM_INPUT = /* @__PURE__ */ new Set([
  8,
  12,
  24,
  28,
  32,
  36,
  56,
  60,
  64,
  68,
  72,
  76,
  88,
  92,
  104,
  108,
  120,
  124
]);
var Core = class {
  constructor(emit, core, shared, memory, parameters = 0) {
    this.emit = emit;
    this.core = core;
    this.shared = shared;
    this.parameters = parameters;
    const e = emit;
    this.words = new Uint32Array(memory.buffer, core[7], CYCLES);
    this.offset = e.local();
    this.lastA = e.local();
    this.lastB = e.local();
    this.skip = e.local();
    this.last30 = e.local();
    this.a = e.local();
    this.b = e.local();
    this.address = e.local();
    e.assign(this.offset, core[6]);
    e.assign(this.lastA, core[1]);
    e.assign(this.lastB, core[2]);
    e.assign(this.skip, core[3]);
    e.assign(this.last30, core[4], 45, 0);
    this.accumulators = [8, 10].map((i) => {
      const pool = [e.local(), e.local(), e.local(), e.local()];
      e.assign(pool[0], core[i]);
      for (let j = 0; j < 3; j++) e.assign(pool[j + 1], core[i + 1] + 4 * j);
      return { current: pool[0], history: pool.slice(1), pool, accAt: core[i], histAt: core[i + 1] };
    });
  }
  emit;
  core;
  shared;
  parameters;
  accumulators;
  offset;
  lastA;
  lastB;
  last30;
  skip;
  stepsSinceCondition = 0;
  a;
  b;
  address;
  words;
  indexed(mem) {
    const e = this.emit;
    e.get(this.offset);
    e.constant(mem);
    e.op(ADD);
    e.constant(255);
    e.op(AND);
    e.constant(2);
    e.op(SHL);
  }
  sat(local) {
    const e = this.emit;
    e.constant(-8388608);
    e.get(local);
    e.get(local);
    e.constant(-8388608);
    e.op(LT, SELECT);
    e.set(this.a);
    e.constant(8388607);
    e.get(this.a);
    e.get(this.a);
    e.constant(8388607);
    e.op(GE, SELECT);
  }
  storeIndexed(base, mem) {
    this.indexed(mem);
    this.emit.get(this.a);
    this.emit.memory(54, base);
  }
  skipValue() {
    const e = this.emit;
    if (this.stepsSinceCondition >= 10) e.constant(0);
    else {
      e.get(this.skip);
      if (this.stepsSinceCondition) {
        e.constant(this.stepsSinceCondition);
        e.op(SHR);
      }
    }
  }
  step(pc) {
    const e = this.emit, w = this.words[pc], slot = pc % 3;
    if (w) {
      const op = w >>> 16 & 124, mem = w >>> 10 & 255, shifted = w >>> 8 & 3, coef = w & 255;
      const A = this.accumulators[0], B = this.accumulators[1];
      let dest = 0, clear = false, shift = [7, 6, 5, 3][shifted];
      const gain = () => {
        e.load(this.parameters ? this.parameters + 2 * pc : this.core[7] + 4 * pc, 44, 0);
      };
      const readsRam = !REPLACES_IRAM_INPUT.has(op) && !(op === 48 && coef & 4) && !(op === 52 && (mem >= 160 && mem < 176 || mem >= 192 && ((mem & 15) === 6 || (mem & 15) >= 10)));
      if (readsRam) {
        if (mem >= 1 && mem <= 4) e.constant([0, 16, 1024, 65536, 4194304][mem]);
        else {
          this.indexed(mem);
          e.memory(40, this.core[0]);
        }
        e.set(this.a);
      }
      const pipe = (acc2) => acc2.history[slot];
      const saturated = (acc2) => {
        this.sat(pipe(acc2));
        e.set(this.a);
      };
      const iram = () => this.storeIndexed(this.core[0], mem);
      let customGain = false;
      switch (op) {
        case 0:
        case 4:
        case 16:
        case 20:
          dest = op & 16 ? 1 : 0;
          clear = (op & 4) !== 0;
          break;
        case 8:
        case 12:
        case 24:
        case 28:
        case 88:
        case 92:
          dest = op === 92 || op < 32 && (op & 16) !== 0 ? 1 : 0;
          clear = op < 32;
          saturated(op & 4 ? B : A);
          iram();
          break;
        case 32:
        case 36:
          dest = shifted >> 1;
          clear = op === 36;
          shift = shifted & 1 ? 6 : 7;
          this.indexed(mem);
          e.memory(40, this.shared[0]);
          e.set(this.a);
          break;
        case 48: {
          dest = coef >> 1 & 1;
          clear = !(coef & 1);
          const special = (coef & 28) === 28;
          if (coef & 4) {
            saturated(this.accumulators[dest]);
            if (special) {
              e.constant(8388607);
              e.constant(-8388608);
              e.get(this.a);
              e.constant(0);
              e.op(GE, SELECT);
              e.set(this.a);
            }
            iram();
          }
          const index = coef >> 5;
          if (index === 6) {
            e.load(this.shared[3]);
            e.constant(11);
            e.op(SHL);
            e.constant(8388607);
            e.op(AND);
          } else e.load(this.shared[2] + 4 * (index === 7 ? 5 : index));
          e.set(this.b);
          if (coef & 8 && !special) {
            e.constant(0);
            e.get(this.b);
            e.op(SUB);
            e.set(this.b);
          }
          if (coef & 16 && !special) {
            e.get(this.b);
            e.constant(8388607);
            e.op(AND);
            e.constant(-1);
            e.op(XOR);
            e.set(this.address);
            e.get(this.address);
            e.constant(8388607);
            e.op(AND);
            e.get(this.address);
            e.get(this.b);
            e.constant(0);
            e.op(GE, SELECT);
            e.set(this.b);
          }
          e.get(this.b);
          e.set(this.lastB);
          e.get(this.b);
          e.constant(16);
          e.op(SHR, 192);
          e.set(this.b);
          customGain = true;
          break;
        }
        case 52: {
          if (mem >= 160 && mem < 176) {
            e.constant(0);
            this.sat(pipe(mem & 1 ? B : A));
            e.memory(54, this.shared[2] + 4 * (mem >> 1 & 7));
            this.indexed(mem);
            e.memory(40, this.core[0]);
            e.set(this.a);
          }
          if (mem >= 192) {
            dest = mem >> 5 & 1;
            clear = (mem & 16) !== 0;
            const reg = this.accumulators[dest];
            switch (mem & 15) {
              case 6:
                e.get(this.lastA);
                e.constant(7);
                e.op(SHR);
                e.set(this.a);
                e.get(this.lastB);
                e.constant(9);
                e.op(SHR);
                e.constant(127);
                e.op(AND);
                gain();
                e.get(this.last30);
                e.op(SELECT);
                e.set(this.b);
                customGain = true;
                break;
              case 7:
                e.save(this.shared[3], pipe(reg));
                break;
              case 10:
              case 11:
                e.constant(0);
                this.sat(pipe(reg));
                e.memory(54, (mem & 15) === 10 ? this.shared[1] : this.shared[5]);
                this.indexed(mem);
                e.memory(40, this.core[0]);
                e.set(this.a);
                break;
              case 12:
              case 13:
              case 14:
              case 15:
                e.assign(this.a, this.shared[4]);
                this.storeIndexed(this.core[0], mem | 240);
                break;
            }
          }
          break;
        }
        case 56:
        case 60:
          saturated(op === 56 ? A : B);
          this.storeIndexed(this.shared[0], mem);
          break;
        case 64:
        case 68:
          e.get(pipe(A));
          e.sign(24);
          e.set(this.a);
          iram();
          clear = op === 68;
          break;
        case 72:
        case 76:
          saturated(A);
          e.constant(0);
          e.get(this.a);
          e.get(this.a);
          e.constant(0);
          e.op(LT, SELECT);
          e.set(this.a);
          iram();
          clear = op === 76;
          break;
        case 80:
          clear = true;
          break;
        case 96:
        case 100:
        case 112:
        case 116:
          e.get(this.a);
          e.constant(-1);
          e.op(XOR);
          e.constant(8388607);
          e.op(AND);
          e.set(this.a);
          clear = (op & 4) !== 0;
          break;
        case 104:
        case 108:
        case 120:
        case 124:
          saturated(A);
          iram();
          e.get(this.a);
          e.constant(-1);
          e.op(XOR);
          e.get(this.a);
          e.get(this.a);
          e.constant(0);
          e.op(op & 16 ? LT : GE, SELECT);
          e.constant(8388607);
          e.op(AND);
          e.set(this.a);
          clear = (op & 4) !== 0;
          break;
      }
      if (this.stepsSinceCondition < 10) {
        e.constant(0);
        e.get(this.a);
        this.skipValue();
        e.constant(1);
        e.op(AND, SELECT);
        e.set(this.a);
      }
      e.get(this.a);
      e.set(this.lastA);
      e.constant(op === 48 ? 1 : 0);
      e.set(this.last30);
      const acc = this.accumulators[dest];
      const old = acc.current;
      const next = acc.pool.find((x) => x !== acc.history[(slot + 1) % 3] && x !== acc.history[(slot + 2) % 3]);
      if (!clear) e.get(old);
      e.get(this.a);
      e.sign(24);
      if (customGain) e.get(this.b);
      else gain();
      e.op(MUL);
      if (this.parameters) e.load(this.parameters + 2 * pc + 1, 45, 0);
      else e.constant(shift);
      e.op(SHR);
      if (!clear) e.op(ADD);
      e.sign(30);
      e.set(next);
      acc.current = next;
      if (op === 80) {
        this.skipValue();
        e.constant(1);
        e.op(SHR);
        e.constant(960);
        e.constant(48);
        e.get(next);
        e.constant(0);
        e.op(LT, SELECT, OR);
        e.set(this.skip);
        this.stepsSinceCondition = -1;
      }
    }
    this.stepsSinceCondition++;
    for (const a of this.accumulators) a.history[slot] = a.current;
  }
  finish() {
    const e = this.emit;
    for (const a of this.accumulators) {
      e.save(a.accAt, a.current);
      for (let i = 0; i < 3; i++) e.save(a.histAt + 4 * i, a.history[i]);
    }
    this.skipValue();
    e.set(this.skip);
    e.save(this.core[3], this.skip);
    e.save(this.core[1], this.lastA);
    e.save(this.core[2], this.lastB);
    e.save(this.core[4], this.last30, 58, 0);
    e.constant(0);
    e.constant(CYCLES);
    e.memory(54, this.core[5]);
  }
};
var EQ = 70;
var NE = 71;
var LE_U = 77;
var SHR_U = 118;
var IF = 4;
var ELSE = 5;
var END = 11;
var VOID = 64;
function eramCycle(s, ctrl, pc) {
  const stage = pc - s.start;
  const event = { start: false, add: 0, commit: false, latch: false };
  if (!s.activeNext && ctrl & 24) {
    s.activeNext = true;
    s.start = pc;
    event.start = true;
  } else if (s.activeNext && stage > 0 && stage <= 4) event.add = ctrl << (stage - 1) * 5;
  if (s.activeCurrent && pc === s.commit) {
    s.activeCurrent = false;
    event.commit = true;
  }
  if (s.activeNext && !event.start && stage === 5) {
    s.activeCurrent = true;
    s.commit = s.start + 10 & 65535;
    s.activeNext = false;
    event.latch = true;
  }
  return event;
}
function eramAddresses(desc) {
  return {
    raw: desc[37],
    data: desc[38],
    pos: desc[39],
    eff: desc[40],
    imm: desc[41],
    high: desc[42],
    wln: desc[43],
    commit: desc[44],
    start: desc[45],
    modeC: desc[46],
    modeN: desc[47],
    activeN: desc[33],
    activeC: desc[34],
    readLatch: desc[28],
    writeLatch: desc[29],
    varOffset: desc[27],
    mask: (1 << desc[31]) - 1
  };
}
function readEramControl(memory, at) {
  const u8 = new Uint8Array(memory.buffer), view = new DataView(memory.buffer);
  return { activeNext: u8[at.activeN] !== 0, start: view.getUint16(at.start, true), activeCurrent: u8[at.activeC] !== 0, commit: view.getUint16(at.commit, true) };
}
var StaticEram = class {
  constructor(e, at, s) {
    this.e = e;
    this.at = at;
    this.s = s;
    this.imm = e.local();
    this.modeN = e.local();
    this.modeC = e.local();
    this.eff = e.local();
    this.high = e.local();
    this.wln = e.local();
    e.assign(this.imm, at.imm);
    e.assign(this.modeN, at.modeN, 45, 0);
    e.assign(this.modeC, at.modeC, 45, 0);
    e.assign(this.eff, at.eff);
    e.assign(this.high, at.high);
    e.assign(this.wln, at.wln);
  }
  e;
  at;
  s;
  imm;
  modeN;
  modeC;
  eff;
  high;
  wln;
  started = false;
  added = false;
  latched = false;
  tick(ctrl, pc) {
    const e = this.e, event = eramCycle(this.s, ctrl, pc);
    if (event.start) {
      this.started = true;
      e.constant(ctrl);
      e.set(this.modeN);
      e.constant(0);
      e.set(this.imm);
    }
    if (event.add) {
      this.added = true;
      e.get(this.imm);
      e.constant(event.add);
      e.op(ADD);
      e.set(this.imm);
    }
    if (event.commit) {
      e.get(this.modeC);
      e.constant(16);
      e.op(EQ, IF, VOID);
      this.address();
      e.get(this.wln);
      this.crunch();
      e.load(this.at.raw, 45, 0);
      e.op(SELECT);
      e.memory(54, this.at.data);
      e.op(ELSE);
      e.constant(0);
      this.address();
      e.memory(40, this.at.data);
      e.sign(24);
      e.memory(54, this.at.readLatch);
      e.op(END);
    }
    if (event.latch) {
      this.latched = true;
      e.get(this.modeN);
      e.set(this.modeC);
      e.assign(this.wln, this.at.writeLatch);
      e.get(this.modeN);
      e.constant(24);
      e.op(EQ, IF, VOID);
      e.load(this.at.pos);
      e.load(this.at.varOffset);
      e.constant(12);
      e.op(SHR, ADD);
      e.get(this.imm);
      e.constant(1);
      e.op(SHR_U);
      e.constant(1);
      e.op(AND, ADD);
      e.set(this.eff);
      e.get(this.imm);
      e.constant(256);
      e.op(AND);
      e.set(this.high);
      e.op(ELSE);
      e.load(this.at.pos);
      e.get(this.imm);
      e.op(ADD);
      e.set(this.eff);
      e.op(END);
      e.get(this.high);
      e.op(IF, VOID);
      e.get(this.eff);
      e.constant(262144);
      e.constant(786432);
      e.load(this.at.pos);
      e.constant(16384);
      e.op(LE_U, SELECT, ADD);
      e.set(this.eff);
      e.op(END);
    }
  }
  address() {
    const e = this.e;
    e.get(this.eff);
    e.constant(this.at.mask);
    e.op(AND);
    e.constant(2);
    e.op(SHL);
  }
  /** Push crunch(writeLatchNext): the 16-bit ERAM compression keeps 22, 24, 26 or 28 high bits. */
  crunch() {
    const e = this.e;
    e.get(this.wln);
    e.constant(4294966272 | 0);
    e.constant(4294967040 | 0);
    e.constant(4294967232 | 0);
    e.constant(4294967280 | 0);
    this.differs(5);
    e.op(SELECT);
    this.differs(3);
    e.op(SELECT);
    this.differs(1);
    e.op(SELECT);
    e.op(AND);
  }
  /** ((x << k) & 0xc00000) != ((x >> 1) & 0x400000) * 3 */
  differs(k) {
    const e = this.e;
    e.get(this.wln);
    e.constant(k);
    e.op(SHL);
    e.constant(12582912);
    e.op(AND);
    e.get(this.wln);
    e.constant(1);
    e.op(SHR);
    e.constant(4194304);
    e.op(AND);
    e.constant(3);
    e.op(MUL);
    e.op(NE);
  }
  finish(entry) {
    const e = this.e, at = this.at, s = this.s;
    const flag = (address2, value) => {
      e.constant(0);
      e.constant(value ? 1 : 0);
      e.memory(58, address2, 0);
    };
    if (s.activeNext !== entry.activeNext) flag(at.activeN, s.activeNext);
    if (s.activeCurrent !== entry.activeCurrent) flag(at.activeC, s.activeCurrent);
    if (this.started) {
      e.constant(0);
      e.constant(s.start);
      e.memory(59, at.start, 1);
      e.save(at.modeN, this.modeN, 58, 0);
    }
    if (this.started || this.added) e.save(at.imm, this.imm);
    if (this.latched) {
      e.constant(0);
      e.constant(s.commit);
      e.memory(59, at.commit, 1);
      e.save(at.modeC, this.modeC, 58, 0);
      e.save(at.eff, this.eff);
      e.save(at.high, this.high);
      e.save(at.wln, this.wln);
    }
  }
};
function compile(memory, desc, tick, start, end, entry) {
  const shared = desc.subarray(24);
  const words = [desc.subarray(0, 12), desc.subarray(12, 24)].map((core) => new Uint32Array(memory.buffer, core[7], CYCLES));
  for (const program of words) {
    for (const word of program.subarray(start, end)) {
      const op = word >>> 16 & 124, mem = word >>> 10 & 255;
      if (op === 52 && mem >= 192 && (mem & 15) < 4) return null;
    }
  }
  const segment = (eram, finish) => {
    const emit = new Body();
    const cores = [new Core(emit, desc.subarray(0, 12), shared, memory, desc[35]), new Core(emit, desc.subarray(12, 24), shared, memory, desc[36])];
    for (let pc = start; pc < end; pc++) {
      eram(emit, cores[1].words[pc] >>> 23 & 31, pc);
      cores[1].step(pc);
      cores[0].step(pc);
    }
    cores[0].finish();
    cores[1].finish();
    finish?.(emit);
    return emit;
  };
  const bodies = [];
  if (!shared[7]) bodies.push(segment(() => {
  }));
  else {
    if (!entry) throw new Error("ERAM segment without a predicted entry state");
    const at = eramAddresses(desc);
    let scheduled;
    bodies.push(segment(
      (emit, ctrl, pc) => {
        scheduled ??= new StaticEram(emit, at, { ...entry });
        scheduled.tick(ctrl, pc);
      },
      () => scheduled.finish(entry)
    ));
    bodies.push(segment((emit, ctrl, pc) => {
      if (!(ctrl & 24)) {
        emit.load(shared[9], 45, 0);
        emit.load(shared[10], 45, 0);
        emit.op(OR, IF, VOID);
      }
      emit.constant(shared[6]);
      emit.constant(ctrl);
      emit.constant(pc);
      emit.op(16, 0);
      if (!(ctrl & 24)) emit.op(END);
    }));
    const guard = new Body();
    const test = (address2, value, op, align) => {
      guard.load(address2, op, align);
      guard.constant(value);
      guard.op(EQ);
    };
    test(at.activeN, +entry.activeNext, 45, 0);
    test(at.activeC, +entry.activeCurrent, 45, 0);
    guard.op(AND);
    if (entry.activeNext) {
      test(at.start, entry.start, 47, 1);
      guard.op(AND);
    }
    if (entry.activeCurrent) {
      test(at.commit, entry.commit, 47, 1);
      guard.op(AND);
    }
    guard.op(IF, VOID);
    guard.call(1);
    guard.op(ELSE);
    guard.call(2);
    guard.op(END);
    bodies.push(guard);
  }
  const sharedMemory = typeof SharedArrayBuffer !== "undefined" && memory.buffer instanceof SharedArrayBuffer;
  const bytes = build(sharedMemory, bodies);
  const module = new WebAssembly.Module(bytes);
  const instance = new WebAssembly.Instance(module, { e: { m: memory, t: tick } });
  return { run: instance.exports.run, bytes: bytes.length };
}
function predictEram(program, live) {
  const state = { ...live }, entries = [];
  for (let frame = 0; frame < 2; frame++) {
    for (let pc = 0; pc < CYCLES; pc++) {
      if (frame && pc % SEGMENT === 0) entries.push({ ...state });
      eramCycle(state, program[pc] >>> 23 & 31, pc);
    }
  }
  return entries;
}
function structuralWord(w) {
  if (w === 0 || (w >>> 16 & 124) === 48) return w;
  return (w & ~255 | 2147483648) >>> 0;
}
var SEGMENT = 96;
function createEspJit(timing = "cycle") {
  const desktop = timing === "desktop";
  let compiled = 0, unsupported = 0, generatedBytes = 0, compileMs = 0, cacheHits = 0;
  let retiredCompiledFrames = 0, retiredInterpretedFrames = 0;
  const live = /* @__PURE__ */ new Map();
  function read(memory, address2) {
    return new Uint32Array(memory.buffer, address2, 2);
  }
  return {
    options: {
      defussEspDesktop: desktop,
      defussEspCompile(memory, address2, tick) {
        const desc = new Uint32Array(memory.buffer, address2, 48);
        let chips = live.get(memory);
        if (!chips) {
          chips = /* @__PURE__ */ new Map();
          live.set(memory, chips);
        }
        const key = desc[32], previous = chips.get(key);
        const first = new Uint32Array(memory.buffer, desc[7], CYCLES);
        const second = new Uint32Array(memory.buffer, desc[19], CYCLES);
        if (previous && first.every((v, i) => structuralWord(v) === previous.signature[i]) && second.every((v, i) => structuralWord(v) === previous.signature[CYCLES + i])) {
          cacheHits++;
          return previous.run;
        }
        const start = performance.now();
        const signature = new Uint32Array(2 * CYCLES), segments = [];
        for (let i = 0; i < CYCLES; i++) {
          signature[i] = structuralWord(first[i]);
          signature[CYCLES + i] = structuralWord(second[i]);
        }
        const entries = desc[31] ? predictEram(second, readEramControl(memory, eramAddresses(desc))) : [];
        for (let offset = 0; offset < CYCLES; offset += SEGMENT) {
          const entry = entries[offset / SEGMENT];
          const words = new Uint32Array(2 * SEGMENT + 4);
          words.set(signature.subarray(offset, offset + SEGMENT));
          words.set(signature.subarray(CYCLES + offset, CYCLES + offset + SEGMENT), SEGMENT);
          if (entry) words.set([+entry.activeNext, entry.activeNext ? entry.start : 0, +entry.activeCurrent, entry.activeCurrent ? entry.commit : 0], 2 * SEGMENT);
          const old = previous?.segments[offset / SEGMENT];
          if (old && words.every((word, i) => word === old.signature[i])) {
            segments.push(old);
            continue;
          }
          const result = compile(memory, desc, tick, offset, offset + SEGMENT, entry);
          if (result) {
            compiled++;
            generatedBytes += result.bytes;
          }
          segments.push({ signature: words, run: result?.run ?? null });
        }
        const run = segments.some((s) => !s.run) ? null : dispatch(segments.map((s) => s.run));
        if (!run) {
          unsupported++;
          if (desktop) throw new Error("Desktop ESP execution does not support a program with delayed jumps");
        }
        chips.set(key, { signature, run, segments });
        compileMs += performance.now() - start;
        return run;
      },
      defussEspRelease(memory, address2) {
        const chips = live.get(memory);
        if (!chips || !chips.delete(address2)) return;
        if (!chips.size) live.delete(memory);
        const counts = read(memory, address2);
        retiredCompiledFrames += counts[0];
        retiredInterpretedFrames += counts[1];
      }
    },
    get stats() {
      let compiledFrames = retiredCompiledFrames, interpretedFrames = retiredInterpretedFrames;
      for (const [memory, chips] of live) for (const address2 of chips.keys()) {
        const counters = read(memory, address2);
        compiledFrames += counters[0];
        interpretedFrames += counters[1];
      }
      return { compiled, unsupported, generatedBytes, compileMs, cacheHits, compiledFrames, interpretedFrames };
    }
  };
}

// src/jit/dsp563.ts
var I32 = 127;
var I64 = 126;
var MASK56 = 0xffffffffffffffn;
var IF2 = 4;
var ELSE2 = 5;
var END2 = 11;
var BR = 12;
var BR_IF = 13;
var RETURN = 15;
var BLOCK = 2;
var LOOP = 3;
var VOID2 = 64;
var SELECT2 = 27;
var LOCAL_TEE = 34;
var I32_EQZ = 69;
var I32_EQ = 70;
var I32_NE = 71;
var I32_LT_S = 72;
var I32_LT_U = 73;
var I32_GT_U = 75;
var I32_LE_S = 76;
var I32_GE_U = 79;
var I64_EQZ = 80;
var I64_NE = 82;
var I64_LT_S = 83;
var I64_GT_S = 85;
var I64_GT_U = 86;
var I32_ADD = 106;
var I32_SUB = 107;
var I32_AND = 113;
var I32_OR = 114;
var I32_XOR = 115;
var I32_SHL = 116;
var I32_SHR_S = 117;
var I32_SHR_U = 118;
var I64_ADD = 124;
var I64_SUB = 125;
var I64_MUL = 126;
var I64_AND = 131;
var I64_OR = 132;
var I64_XOR = 133;
var I64_SHL = 134;
var I64_SHR_S = 135;
var I64_SHR_U = 136;
var I32_WRAP = 167;
var I64_EXTEND_S = 172;
var I64_EXTEND_U = 173;
var LOAD32 = 40;
var LOAD64 = 41;
var LOAD8U = 45;
var STORE32 = 54;
var STORE64 = 55;
var STORE8 = 58;
var C = 1;
var V = 2;
var Z = 4;
var N = 8;
var U = 16;
var E = 32;
var L = 64;
var S = 128;
var SR_S1 = 2048;
function signed(out, value) {
  for (; ; ) {
    const part = Number(value & 127n);
    value >>= 7n;
    if (value === 0n && !(part & 64) || value === -1n && part & 64) {
      out.push(part);
      return;
    }
    out.push(part | 128);
  }
}
function signed32(out, value) {
  for (; ; ) {
    const part = value & 127;
    value >>= 7;
    if (value === 0 && !(part & 64) || value === -1 && part & 64) {
      out.push(part);
      return;
    }
    out.push(part | 128);
  }
}
function unsigned32(out, value) {
  value >>>= 0;
  while (value > 127) {
    out.push(value & 127 | 128);
    value >>>= 7;
  }
  out.push(value);
}
var Fn = class {
  constructor(params = 1) {
    this.params = params;
  }
  params;
  bytes = [];
  types = [];
  local(type) {
    this.types.push(type);
    return this.params + this.types.length - 1;
  }
  i32(value) {
    this.bytes.push(65);
    signed32(this.bytes, value | 0);
  }
  i64(value) {
    this.bytes.push(66);
    const v = BigInt.asIntN(64, value);
    if (v >= -0x80000000n && v <= 0x7fffffffn) signed32(this.bytes, Number(v));
    else signed(this.bytes, v);
  }
  get(local) {
    this.bytes.push(32);
    unsigned32(this.bytes, local);
  }
  set(local) {
    this.bytes.push(33);
    unsigned32(this.bytes, local);
  }
  tee(local) {
    this.bytes.push(LOCAL_TEE);
    unsigned32(this.bytes, local);
  }
  op(...ops) {
    for (const o of ops) this.bytes.push(o);
  }
  /** Access at an absolute address (op is a load or store opcode). */
  mem(op, address2) {
    const align = op === LOAD64 || op === STORE64 ? 3 : op === LOAD8U || op === STORE8 ? 0 : 2;
    this.bytes.push(op, align);
    unsigned32(this.bytes, address2);
  }
  load(op, address2, local) {
    this.i32(0);
    this.mem(op, address2);
    this.set(local);
  }
  store(op, address2, local) {
    this.i32(0);
    this.get(local);
    this.mem(op, address2);
  }
  /** Locals as runs of equal type, then the body. */
  encode() {
    const runs = [];
    for (const type of this.types) {
      const last = runs[runs.length - 1];
      if (last && last[1] === type) last[0]++;
      else runs.push([1, type]);
    }
    const head = [];
    unsigned32(head, runs.length);
    for (const [count, type] of runs) {
      unsigned32(head, count);
      head.push(type);
    }
    const size = [];
    unsigned32(size, head.length + this.bytes.length + 1);
    return { size, head, body: this.bytes };
  }
};
function moduleBytes(fn, shared) {
  const section = (id, content) => [id, ...unsigned(content.length)].concat(content);
  const memory = shared ? [3, 0, ...unsigned(65536)] : [0, 0];
  const { size, head, body } = fn.encode();
  const code = 1 + size.length + head.length + body.length + 1;
  const prefix = [0, 97, 115, 109, 1, 0, 0, 0].concat(
    section(1, [1, 96, 1, I32, 1, I32]),
    section(2, [1, 1, 101, 1, 109, 2, ...memory]),
    section(3, [1, 0]),
    section(7, [1, 3, 114, 117, 110, 0, 0]),
    [10],
    unsigned(code),
    [1],
    size,
    head
  );
  const out = new Uint8Array(prefix.length + body.length + 1);
  out.set(prefix);
  out.set(body, prefix.length);
  out[out.length - 1] = END2;
  return out;
}
var INLINE = /* @__PURE__ */ new Set([9, 10, 11, 16, 17]);
var isJump = (kind) => kind !== 0 && !INLINE.has(kind);
var Block = class {
  constructor(d, view, start, words) {
    this.d = d;
    this.view = view;
    this.start = start;
    this.words = words;
    this.s1 = (view.getUint32(d.sr, true) & SR_S1) !== 0;
    const bank = (name) => {
      const locals = Array.from({ length: 8 }, () => this.f.local(I32));
      return new Proxy(locals, { get: (t, key) => {
        if (typeof key === "string" && /^[0-7]$/.test(key)) this.used.add(name + key);
        return Reflect.get(t, key);
      } });
    };
    this.r = bank("r");
    this.n = bank("n");
  }
  d;
  view;
  start;
  words;
  f = new Fn();
  /** Register groups the block reads or writes; only these are loaded and stored. */
  used = /* @__PURE__ */ new Set();
  regs = {
    x0: this.f.local(I32),
    x1: this.f.local(I32),
    y0: this.f.local(I32),
    y1: this.f.local(I32),
    a: this.f.local(I64),
    b: this.f.local(I64),
    sr: this.f.local(I32),
    alu: this.f.local(I64),
    ab: this.f.local(I32),
    dirty: this.f.local(I32),
    sp: this.f.local(I32),
    sc: this.f.local(I32),
    lc: this.f.local(I32)
  };
  get x0() {
    this.used.add("x");
    return this.regs.x0;
  }
  get x1() {
    this.used.add("x");
    return this.regs.x1;
  }
  get y0() {
    this.used.add("y");
    return this.regs.y0;
  }
  get y1() {
    this.used.add("y");
    return this.regs.y1;
  }
  get a() {
    this.used.add("a");
    return this.regs.a;
  }
  get b() {
    this.used.add("b");
    return this.regs.b;
  }
  get sr() {
    this.used.add("sr");
    return this.regs.sr;
  }
  get alu() {
    this.used.add("ccr");
    return this.regs.alu;
  }
  get ab() {
    this.used.add("ccr");
    return this.regs.ab;
  }
  get dirty() {
    this.used.add("ccr");
    return this.regs.dirty;
  }
  get sp() {
    this.used.add("stack");
    return this.regs.sp;
  }
  get sc() {
    this.used.add("stack");
    return this.regs.sc;
  }
  get lc() {
    this.used.add("lc");
    return this.regs.lc;
  }
  done = this.f.local(I32);
  pcOut = this.f.local(I32);
  r;
  n;
  agu = /* @__PURE__ */ new Map();
  t32 = [];
  t64 = [];
  used32 = 0;
  used64 = 0;
  writes = { x: false, y: false, a: false, b: false, ccr: false, stack: false, lc: false, r: /* @__PURE__ */ new Set(), n: /* @__PURE__ */ new Set() };
  writesMemory = false;
  /** Scale-up mode (SR S1) as compiled; the entry guard requires it unchanged. */
  s1;
  /** Scratch locals, recycled per instruction. */
  tmp32() {
    if (this.used32 === this.t32.length) this.t32.push(this.f.local(I32));
    return this.t32[this.used32++];
  }
  tmp64() {
    if (this.used64 === this.t64.length) this.t64.push(this.f.local(I64));
    return this.t64[this.used64++];
  }
  resetTemps() {
    this.used32 = this.used64 = 0;
  }
  /** Address-modifier constants for Rn as compiled; the prologue checks they still hold. Bit-reverse is refused. */
  aguOf(i) {
    let g = this.agu.get(i);
    if (!g) {
      const m = this.view.getUint32(this.d.m + 4 * i, true), t = m & 65535;
      g = {
        m,
        mask: this.view.getUint32(this.d.mMask + 4 * i, true),
        modulo: this.view.getUint32(this.d.mModulo + 4 * i, true),
        mode: t === 65535 ? "linear" : t <= 32767 ? "modulo" : "wrap",
        lm: -1,
        lmask: -1,
        lmod: -1
      };
      if (g.mode === "modulo") {
        g.lm = this.f.local(I32);
        g.lmask = this.f.local(I32);
        g.lmod = this.f.local(I32);
      }
      this.agu.set(i, g);
    }
    return (g.m & 65535) === 0 ? null : g;
  }
};
function aguUpdate(k, i, add, nLocal, out) {
  const f = k.f, g = k.aguOf(i);
  const op = add ? I32_ADD : I32_SUB;
  const step = () => nLocal === null ? f.i32(1) : f.get(nLocal);
  if (g.mode === "linear") {
    f.get(k.r[i]);
    step();
    f.op(op);
    f.i32(16777215);
    f.op(I32_AND);
    f.set(out);
    return;
  }
  if (g.mode === "wrap") {
    const temp = k.tmp32();
    f.get(k.r[i]);
    f.i32(g.mask);
    f.op(I32_AND);
    f.set(temp);
    f.get(k.r[i]);
    f.get(temp);
    f.op(I32_XOR);
    f.get(temp);
    step();
    f.op(op);
    f.i32(g.mask);
    f.op(I32_AND);
    f.op(I32_OR);
    f.set(out);
    return;
  }
  const n = k.tmp32(), lower = k.tmp32(), mod = k.tmp32();
  step();
  f.i32(8);
  f.op(I32_SHL);
  f.i32(8);
  f.op(I32_SHR_S);
  f.set(n);
  f.get(k.r[i]);
  f.get(g.lmask);
  f.i32(-1);
  f.op(I32_XOR);
  f.op(I32_AND);
  f.set(lower);
  f.get(k.r[i]);
  f.get(n);
  f.op(op);
  f.set(out);
  f.get(g.lmod);
  f.i32(0);
  f.get(n);
  f.get(g.lmask);
  f.op(I32_AND);
  f.op(SELECT2);
  f.set(mod);
  f.get(out);
  f.get(lower);
  f.op(I32_LT_U, IF2, VOID2);
  f.get(out);
  f.get(mod);
  f.op(I32_ADD);
  f.set(out);
  f.op(END2);
  f.get(out);
  f.get(lower);
  f.get(g.lm);
  f.op(I32_ADD);
  f.op(I32_GT_U, IF2, VOID2);
  f.get(out);
  f.get(mod);
  f.op(I32_SUB);
  f.set(out);
  f.op(END2);
  f.get(out);
  f.i32(16777215);
  f.op(I32_AND);
  f.set(out);
}
function effective(k, mmm, rrr, ea, newR, ext) {
  const f = k.f;
  if (mmm === 6) {
    if (ext === void 0) return false;
    if (rrr === 4) return "imm";
    if (rrr !== 0 || !constantInMemory(k, ext)) return false;
    f.i32(ext);
    f.set(ea);
    return "abs";
  }
  if (!k.aguOf(rrr)) return false;
  f.get(k.r[rrr]);
  f.set(newR);
  switch (mmm) {
    case 0:
      f.get(k.r[rrr]);
      f.set(ea);
      aguUpdate(k, rrr, false, k.n[rrr], newR);
      break;
    case 1:
      f.get(k.r[rrr]);
      f.set(ea);
      aguUpdate(k, rrr, true, k.n[rrr], newR);
      break;
    case 2:
      f.get(k.r[rrr]);
      f.set(ea);
      aguUpdate(k, rrr, false, null, newR);
      break;
    case 3:
      f.get(k.r[rrr]);
      f.set(ea);
      aguUpdate(k, rrr, true, null, newR);
      break;
    case 4:
      f.get(k.r[rrr]);
      f.set(ea);
      break;
    case 5:
      aguUpdate(k, rrr, true, k.n[rrr], ea);
      break;
    case 7:
      aguUpdate(k, rrr, false, null, newR);
      f.get(newR);
      f.set(ea);
      break;
    default:
      return false;
  }
  return true;
}
function constantInMemory(k, ea) {
  return ea < k.d.bridged ? ea < k.d.sizeXY : ea < k.d.sizeP;
}
function inMemory(k, ea) {
  const f = k.f, d = k.d;
  f.get(ea);
  f.i32(d.bridged);
  f.op(I32_LT_U);
  f.op(IF2, I32);
  f.get(ea);
  f.i32(d.sizeXY);
  f.op(I32_LT_U);
  f.op(ELSE2);
  f.get(ea);
  f.i32(d.sizeP);
  f.op(I32_LT_U);
  f.op(END2);
}
function address(k, ea, area) {
  const f = k.f, d = k.d;
  f.i32(area === "x" ? d.memX : d.memY);
  f.i32(d.memP);
  f.get(ea);
  f.i32(d.bridged);
  f.op(I32_LT_U);
  f.op(SELECT2);
  f.get(ea);
  f.i32(2);
  f.op(I32_SHL);
  f.op(I32_ADD);
}
function readMem(k, ea, area, out) {
  address(k, ea, area);
  k.f.mem(LOAD32, 0);
  k.f.set(out);
}
function writeMem(k, ea, area, value, selfModified) {
  const f = k.f;
  k.writesMemory = true;
  address(k, ea, area);
  f.get(value);
  f.i32(16777215);
  f.op(I32_AND);
  f.mem(STORE32, 0);
  if (k.d.bridged <= k.start + k.words) {
    f.get(ea);
    f.i32(Math.max(k.start, k.d.bridged));
    f.op(I32_GE_U);
    f.get(ea);
    f.i32(k.start + k.words);
    f.op(I32_LT_U);
    f.op(I32_AND);
    f.get(selfModified);
    f.op(I32_OR);
    f.set(selfModified);
  }
}
function setFlag(k, bit) {
  k.f.get(k.sr);
  k.f.i32(bit);
  k.f.op(I32_OR);
  k.f.set(k.sr);
}
function putFlag(k, bit) {
  const f = k.f, c = k.tmp32();
  f.set(c);
  f.get(k.sr);
  f.i32(~bit);
  f.op(I32_AND);
  f.get(c);
  f.i32(Math.log2(bit));
  f.op(I32_SHL);
  f.op(I32_OR);
  f.set(k.sr);
}
function limited(k, acc, out) {
  const f = k.f, t = k.tmp64(), up = k.s1 ? 1n : 0n;
  f.get(acc);
  f.i64(8n + up);
  f.op(I64_SHL);
  f.i64(8n);
  f.op(I64_SHR_S);
  f.set(t);
  f.get(t);
  f.i64(-140737488355328n);
  f.op(I64_LT_S, IF2, VOID2);
  setFlag(k, L);
  f.i32(8388608);
  f.set(out);
  f.op(ELSE2);
  f.get(t);
  f.i64(140737471578112n);
  f.op(I64_GT_S, IF2, VOID2);
  setFlag(k, L);
  f.i32(8388607);
  f.set(out);
  f.op(ELSE2);
  f.get(acc);
  f.i64(24n - up);
  f.op(I64_SHR_U);
  f.op(I32_WRAP);
  f.i32(16777215);
  f.op(I32_AND);
  f.set(out);
  f.op(END2, END2);
}
function wordToAcc(k, value) {
  const f = k.f;
  f.get(value);
  f.i32(8);
  f.op(I32_SHL);
  f.i32(8);
  f.op(I32_SHR_S);
  f.op(I64_EXTEND_S);
  f.i64(24n);
  f.op(I64_SHL);
  f.i64(MASK56);
  f.op(I64_AND);
}
var ACC_A = 14;
var ACC_B = 15;
function readReg(k, id, out) {
  const f = k.f;
  switch (id) {
    case 4:
      f.get(k.x0);
      break;
    case 5:
      f.get(k.x1);
      break;
    case 6:
      f.get(k.y0);
      break;
    case 7:
      f.get(k.y1);
      break;
    case 8:
    case 9:
      f.get(id === 8 ? k.a : k.b);
      f.op(I32_WRAP);
      f.i32(16777215);
      f.op(I32_AND);
      break;
    case 10:
    case 11:
      f.get(id === 10 ? k.a : k.b);
      f.i64(48n);
      f.op(I64_SHR_U);
      f.op(I32_WRAP);
      f.i32(24);
      f.op(I32_SHL);
      f.i32(24);
      f.op(I32_SHR_S);
      f.i32(16777215);
      f.op(I32_AND);
      break;
    case 12:
    case 13:
      f.get(id === 12 ? k.a : k.b);
      f.i64(24n);
      f.op(I64_SHR_U);
      f.op(I32_WRAP);
      f.i32(16777215);
      f.op(I32_AND);
      break;
    case ACC_A:
    case ACC_B:
      limited(k, id === ACC_A ? k.a : k.b, out);
      return true;
    default:
      if ((id & 24) === 16) f.get(k.r[id & 7]);
      else if ((id & 24) === 24) f.get(k.n[id & 7]);
      else return false;
  }
  f.set(out);
  return true;
}
function writeReg(k, id, value) {
  const f = k.f;
  const acc = (which, keep, shift, mask) => {
    k.writes[which === k.a ? "a" : "b"] = true;
    f.get(which);
    f.i64(keep);
    f.op(I64_AND);
    f.get(value);
    f.i32(mask);
    f.op(I32_AND);
    f.op(I64_EXTEND_U);
    f.i64(shift);
    f.op(I64_SHL);
    f.op(I64_OR);
    f.set(which);
  };
  switch (id) {
    case 4:
      f.get(value);
      f.set(k.x0);
      k.writes.x = true;
      return true;
    case 5:
      f.get(value);
      f.set(k.x1);
      k.writes.x = true;
      return true;
    case 6:
      f.get(value);
      f.set(k.y0);
      k.writes.y = true;
      return true;
    case 7:
      f.get(value);
      f.set(k.y1);
      k.writes.y = true;
      return true;
    case 8:
    case 9:
      acc(id === 8 ? k.a : k.b, 0xffffffff000000n, 0n, 16777215);
      return true;
    case 10:
    case 11:
      acc(id === 10 ? k.a : k.b, 0x00ffffffffffffn, 48n, 255);
      return true;
    case 12:
    case 13:
      acc(id === 12 ? k.a : k.b, 0xff000000ffffffn, 24n, 16777215);
      return true;
    case ACC_A:
    case ACC_B: {
      const which = id === ACC_A ? k.a : k.b;
      k.writes[id === ACC_A ? "a" : "b"] = true;
      wordToAcc(k, value);
      f.set(which);
      return true;
    }
    default:
      if ((id & 24) === 16) {
        f.get(value);
        f.set(k.r[id & 7]);
        k.writes.r.add(id & 7);
        return true;
      }
      if ((id & 24) === 24) {
        f.get(value);
        f.set(k.n[id & 7]);
        k.writes.n.add(id & 7);
        return true;
      }
      return false;
  }
}
var EE = [4, 5, ACC_A, ACC_B];
var FF = [6, 7, ACC_A, ACC_B];
function jjj(k, code, d) {
  const f = k.f;
  if (code < 2) {
    f.get(d ? k.a : k.b);
    return;
  }
  if (code < 4) {
    const [hi, lo] = code === 2 ? [k.x1, k.x0] : [k.y1, k.y0];
    f.get(hi);
    f.op(I64_EXTEND_U);
    f.i64(24n);
    f.op(I64_SHL);
    f.get(lo);
    f.op(I64_EXTEND_U);
    f.op(I64_OR);
    f.i64(16n);
    f.op(I64_SHL);
    f.i64(16n);
    f.op(I64_SHR_S);
    f.i64(MASK56);
    f.op(I64_AND);
    return;
  }
  wordToAcc(k, [k.x0, k.y0, k.x1, k.y1][code - 4]);
}
function zero(k, value) {
  k.f.get(value);
  k.f.op(I64_EQZ);
  putFlag(k, Z);
}
function markDirty(k, mask, value, d) {
  const f = k.f;
  k.writes.ccr = true;
  f.get(k.dirty);
  f.i32(mask);
  f.op(I32_OR);
  f.set(k.dirty);
  f.get(value);
  f.set(k.alu);
  f.i32(d);
  f.set(k.ab);
}
function overflow(k, unlimited, result) {
  const f = k.f;
  f.get(unlimited);
  f.i64(48n);
  f.op(I64_SHR_S);
  f.get(result);
  f.i64(48n);
  f.op(I64_SHR_S);
  f.op(I64_XOR);
  f.i64(255n);
  f.op(I64_AND);
  f.i64(0n);
  f.op(I64_NE);
  putFlag(k, V);
}
function limitByV(k) {
  const f = k.f;
  f.get(k.sr);
  f.i32(V);
  f.op(I32_AND);
  f.op(IF2, VOID2);
  setFlag(k, L);
  f.op(END2);
}
function flushCcr(k) {
  const f = k.f, m2 = k.tmp32(), mask = k.s1 ? 511 : 1022, msb = k.s1 ? 46n : 47n;
  f.get(k.dirty);
  f.op(IF2, VOID2);
  f.i32(0);
  f.set(k.dirty);
  k.writes.ccr = true;
  f.get(k.alu);
  f.i64(46n);
  f.op(I64_SHR_U);
  f.op(I32_WRAP);
  f.i32(mask);
  f.op(I32_AND);
  f.set(m2);
  f.get(m2);
  f.i32(mask);
  f.op(I32_NE);
  f.get(m2);
  f.i32(0);
  f.op(I32_NE);
  f.op(I32_AND);
  putFlag(k, E);
  f.get(k.alu);
  f.i64(msb);
  f.op(I64_SHR_U);
  f.get(k.alu);
  f.i64(msb - 1n);
  f.op(I64_SHR_U);
  f.op(I64_XOR);
  f.i64(1n);
  f.op(I64_AND);
  f.op(I64_EQZ);
  putFlag(k, U);
  f.get(k.alu);
  f.i64(55n);
  f.op(I64_SHR_U);
  f.op(I32_WRAP);
  f.i32(1);
  f.op(I32_AND);
  putFlag(k, N);
  f.op(END2);
}
function aluOp(k, code, op) {
  const f = k.f, byte = op & 255, d = byte >> 3 & 1, acc = d ? k.b : k.a;
  const out = k.tmp64();
  switch (code) {
    case 0:
      return null;
    case 1: {
      const [s1, s2] = [[k.x0, k.x0], [k.y0, k.y0], [k.x1, k.x0], [k.y1, k.y0], [k.x0, k.y1], [k.y0, k.x0], [k.x1, k.y0], [k.y1, k.x1]][byte >> 4 & 7];
      const res = k.tmp64();
      for (const s of [s1, s2]) {
        f.get(s);
        f.i32(8);
        f.op(I32_SHL);
        f.i32(8);
        f.op(I32_SHR_S);
        f.op(I64_EXTEND_S);
      }
      f.op(I64_MUL);
      f.i64(1n);
      f.op(I64_SHL);
      if (byte & 4) {
        f.set(res);
        f.i64(0n);
        f.get(res);
        f.op(I64_SUB);
      }
      if (byte & 2) {
        f.get(acc);
        f.i64(8n);
        f.op(I64_SHL);
        f.i64(8n);
        f.op(I64_SHR_S);
        f.op(I64_ADD);
      }
      f.set(res);
      f.get(res);
      f.i64(MASK56);
      f.op(I64_AND);
      f.set(out);
      zero(k, out);
      overflow(k, res, out);
      limitByV(k);
      markDirty(k, E | U | N, out, d);
      if (byte & 1) {
        const rounder = k.s1 ? 0x400000n : 0x800000n, mask = (rounder << 1n) - 1n;
        f.get(out);
        f.i64(rounder);
        f.op(I64_ADD);
        f.set(res);
        f.get(res);
        f.i64(mask);
        f.op(I64_AND);
        f.op(I64_EQZ, IF2, VOID2);
        f.get(res);
        f.i64(~(rounder << 1n));
        f.op(I64_AND);
        f.set(res);
        f.op(END2);
        f.get(res);
        f.i64(~mask);
        f.op(I64_AND);
        f.set(res);
        f.get(res);
        f.i64(MASK56);
        f.op(I64_AND);
        f.set(out);
        zero(k, out);
        overflow(k, res, out);
        limitByV(k);
        markDirty(k, E | U | N, out, d);
      }
      return { d, value: out };
    }
    case 2:
    case 3:
    case 5: {
      const jj = byte >> 4 & 7, res = k.tmp64();
      f.get(acc);
      jjj(k, jj, d);
      f.op(code === 2 ? I64_ADD : I64_SUB);
      f.set(res);
      f.get(res);
      f.i64(MASK56);
      f.op(I64_AND);
      f.set(out);
      if (code === 2) {
        zero(k, out);
        f.get(res);
        f.i64(MASK56);
        f.op(I64_GT_U);
        putFlag(k, C);
        f.i32(0);
        putFlag(k, V);
      } else {
        f.get(res);
        f.i64(MASK56);
        f.op(I64_GT_U);
        putFlag(k, C);
        f.i32(0);
        putFlag(k, V);
        zero(k, out);
      }
      markDirty(k, E | U | N, out, d);
      return code === 5 ? null : { d, value: out };
    }
    case 4:
      jjj(k, byte >> 4 & 7, d);
      f.set(out);
      return { d, value: out };
    // TFR
    case 6: {
      flushCcr(k);
      zero(k, acc);
      f.i32(0);
      putFlag(k, V);
      markDirty(k, E | U | N, acc, d);
      return null;
    }
    case 7:
    case 8: {
      const t = k.tmp64();
      f.get(acc);
      f.i64(8n);
      f.op(I64_SHL);
      f.i64(8n);
      f.op(I64_SHR_S);
      f.set(t);
      if (code === 7) {
        f.i64(0n);
        f.get(t);
        f.op(I64_SUB);
      } else {
        f.i64(0n);
        f.get(t);
        f.op(I64_SUB);
        f.get(t);
        f.get(t);
        f.i64(0n);
        f.op(I64_LT_S);
        f.op(SELECT2);
      }
      f.i64(MASK56);
      f.op(I64_AND);
      f.set(out);
      zero(k, out);
      if (code === 7) limitByV(k);
      markDirty(k, S | E | U | N, out, d);
      return { d, value: out };
    }
    case 10:
    case 11:
      return shiftOp(k, code === 10, d, d, 1);
    // ASL D, ASR D
    case 12:
    case 13: {
      const d1 = k.tmp32(), res = k.tmp32();
      f.get(acc);
      f.i64(24n);
      f.op(I64_SHR_U);
      f.op(I32_WRAP);
      f.i32(16777215);
      f.op(I32_AND);
      f.set(d1);
      f.get(d1);
      f.i32(code === 12 ? 23 : 0);
      f.op(I32_SHR_U);
      f.i32(1);
      f.op(I32_AND);
      putFlag(k, C);
      if (code === 12) {
        f.get(d1);
        f.i32(1);
        f.op(I32_SHL);
        f.i32(16777215);
        f.op(I32_AND);
      } else {
        f.get(d1);
        f.i32(1);
        f.op(I32_SHR_U);
      }
      f.set(res);
      f.get(acc);
      f.i64(0xff000000ffffffn);
      f.op(I64_AND);
      f.get(res);
      f.op(I64_EXTEND_U);
      f.i64(24n);
      f.op(I64_SHL);
      f.op(I64_OR);
      f.set(out);
      f.get(res);
      f.i32(23);
      f.op(I32_SHR_U);
      putFlag(k, N);
      f.get(res);
      f.op(I32_EQZ);
      putFlag(k, Z);
      f.i32(0);
      putFlag(k, V);
      return { d, value: out };
    }
    case 9: {
      f.i64(0n);
      f.set(out);
      f.get(k.sr);
      f.i32(~(E | N | V));
      f.op(I32_AND);
      f.i32(U | Z);
      f.op(I32_OR);
      f.set(k.sr);
      return { d, value: out };
    }
  }
  return false;
}
function shiftOp(k, left, dst, src, sh) {
  const f = k.f, t = k.tmp64(), out = k.tmp64(), shift = BigInt(sh);
  if (left && sh > 55) return null;
  f.get(src ? k.b : k.a);
  f.i64(8n);
  f.op(I64_SHL);
  f.i64(8n);
  f.op(I64_SHR_S);
  f.set(t);
  if (!sh) f.i32(0);
  else {
    f.get(t);
    f.i64(left ? 56n - shift : shift - 1n);
    f.op(I64_SHR_U);
    f.i64(1n);
    f.op(I64_AND);
    f.op(I32_WRAP);
  }
  putFlag(k, C);
  f.get(t);
  f.i64(shift);
  f.op(left ? I64_SHL : I64_SHR_S);
  f.i64(MASK56);
  f.op(I64_AND);
  f.set(out);
  zero(k, out);
  if (left) {
    const mask = BigInt.asUintN(64, -(1n << 63n) >> shift) >> 8n, v = k.tmp64();
    f.get(t);
    f.i64(BigInt.asIntN(64, mask));
    f.op(I64_AND);
    f.set(v);
    f.get(v);
    f.i64(BigInt.asIntN(64, mask));
    f.op(I64_NE);
    f.get(v);
    f.i64(0n);
    f.op(I64_NE);
    f.op(I32_AND);
    putFlag(k, V);
    limitByV(k);
  } else {
    f.i32(0);
    putFlag(k, V);
  }
  markDirty(k, E | U | N, out, dst);
  return { d: dst, value: out };
}
function moveOp(k, code, op, ext, exit, selfModified, alu) {
  const f = k.f;
  const checkAll = (eas) => {
    for (const ea of eas) {
      inMemory(k, ea);
      f.op(I32_EQZ, IF2, VOID2);
      exit();
      f.op(END2);
    }
    return alu();
  };
  const commit = (rrr, newR, how) => {
    if (how === true) {
      f.get(newR);
      f.set(k.r[rrr]);
      k.writes.r.add(rrr);
    }
  };
  const single = (mmm, rrr, write, body, area, reg) => {
    const ea = k.tmp32(), nR = k.tmp32(), v = k.tmp32();
    const how = effective(k, mmm, rrr, ea, nR, ext);
    if (!how) return false;
    if (how === "imm") {
      if (!write || !alu()) return false;
      f.i32(ext);
      f.set(v);
      return body(null, v) && writeReg(k, reg, v);
    }
    if (!checkAll([ea])) return false;
    commit(rrr, nR, how);
    if (!body(ea, v)) return false;
    if (write) {
      readMem(k, ea, area, v);
      return writeReg(k, reg, v);
    }
    if (!readReg(k, reg, v)) return false;
    writeMem(k, ea, area, v, selfModified);
    return true;
  };
  switch (code) {
    case 0:
      return alu();
    case 1: {
      const writeX = op >> 15 & 1, writeY = op >> 22 & 1, ee = op >> 18 & 3, ff = op >> 16 & 3;
      const MM = op >> 11 & 3, RRR = op >> 8 & 7, mm = op >> 20 & 3, rr = (op >> 13 & 3) + (RRR >= 4 ? 0 : 4);
      const ry = rr & 7, eaX = k.tmp32(), eaY = k.tmp32(), nX = k.tmp32(), nY = k.tmp32();
      if (!effective(k, [4, 1, 2, 3][MM], RRR, eaX, nX) || !effective(k, [4, 1, 2, 3][mm], ry, eaY, nY)) return false;
      if (!checkAll([eaX, eaY])) return false;
      commit(RRR, nX, true);
      commit(ry, nY, true);
      const vx = k.tmp32(), vy = k.tmp32();
      if (!writeX) {
        if (!readReg(k, EE[ee], vx)) return false;
        writeMem(k, eaX, "x", vx, selfModified);
      }
      if (!writeY) {
        if (!readReg(k, FF[ff], vy)) return false;
        writeMem(k, eaY, "y", vy, selfModified);
      }
      if (writeX) {
        readMem(k, eaX, "x", vx);
        writeReg(k, EE[ee], vx);
      }
      if (writeY) {
        readMem(k, eaY, "y", vy);
        writeReg(k, FF[ff], vy);
      }
      return true;
    }
    case 2:
    case 3:
      return single(
        op >> 11 & 7,
        op >> 8 & 7,
        (op >> 15 & 1) === 1,
        () => true,
        code === 2 ? "x" : "y",
        (op >> 20 & 3) << 3 | op >> 16 & 7
      );
    case 9:
    case 10: {
      const ea = k.tmp32(), v = k.tmp32(), write = op >> 15 & 1, id = (op >> 20 & 3) << 3 | op >> 16 & 7;
      const area = code === 9 ? "x" : "y";
      if (!constantInMemory(k, op >> 8 & 63) || !alu()) return false;
      f.i32(op >> 8 & 63);
      f.set(ea);
      if (write) {
        readMem(k, ea, area, v);
        return writeReg(k, id, v);
      }
      if (!readReg(k, id, v)) return false;
      writeMem(k, ea, area, v, selfModified);
      return true;
    }
    case 4:
    case 5: {
      const d = code === 4 ? op >> 17 & 1 : op >> 19 & 1, s2 = k.tmp32();
      const reg = code === 4 ? EE[op >> 18 & 3] : FF[op >> 16 & 3], area = code === 4 ? "x" : "y";
      return single(op >> 11 & 7, op >> 8 & 7, (op >> 15 & 1) === 1, () => {
        limited(k, d ? k.b : k.a, s2);
        if (code === 4) {
          f.get(s2);
          f.set(op >> 16 & 1 ? k.y1 : k.y0);
          k.writes.y = true;
        } else {
          f.get(s2);
          f.set(op >> 18 & 1 ? k.x1 : k.x0);
          k.writes.x = true;
        }
        return true;
      }, area, reg);
    }
    case 6: {
      const v = k.tmp32();
      return alu() && readReg(k, op >> 13 & 31, v) && writeReg(k, op >> 8 & 31, v);
    }
    case 7: {
      const id = op >> 16 & 31, imm = op >> 8 & 255, v = k.tmp32();
      if (!alu()) return false;
      if (id >= 4 && id <= 7) {
        f.i32(imm << 16);
        f.set(v);
        return writeReg(k, id, v);
      }
      if (id === ACC_A || id === ACC_B) {
        k.writes[id === ACC_A ? "a" : "b"] = true;
        f.i64(BigInt(imm << 24 >> 24) << 40n & MASK56);
        f.set(id === ACC_A ? k.a : k.b);
        return true;
      }
      if ((id & 16) === 16) {
        f.i32(imm);
        f.set(v);
        return writeReg(k, id, v);
      }
      return false;
    }
    case 11: {
      const ea = k.tmp32(), nR = k.tmp32(), rrr = op >> 8 & 7;
      if (!effective(k, op >> 11 & 3, rrr, ea, nR) || !alu()) return false;
      commit(rrr, nR, true);
      return true;
    }
    case 8: {
      const lll = (op >> 19 & 1) << 2 | op >> 16 & 3, write = op >> 15 & 1, rrr = op >> 8 & 7;
      const ea = k.tmp32(), nR = k.tmp32(), vx = k.tmp32(), vy = k.tmp32();
      const how = effective(k, op >> 11 & 7, rrr, ea, nR, ext);
      if (!how || how === "imm" || !checkAll([ea])) return false;
      commit(rrr, nR, how);
      const pairs = [[12, 8], [13, 9], [5, 4], [7, 6]];
      if (!write) {
        if (lll < 4) {
          readReg(k, pairs[lll][0], vx);
          readReg(k, pairs[lll][1], vy);
        } else if (lll < 6) {
          const acc = lll === 4 ? k.a : k.b;
          f.get(acc);
          f.i64(24n);
          f.op(I64_SHR_U);
          f.op(I32_WRAP);
          f.i32(16777215);
          f.op(I32_AND);
          f.set(vx);
          f.get(acc);
          f.op(I32_WRAP);
          f.i32(16777215);
          f.op(I32_AND);
          f.set(vy);
        } else {
          limited(k, lll === 6 ? k.a : k.b, vx);
          limited(k, lll === 6 ? k.b : k.a, vy);
        }
        writeMem(k, ea, "x", vx, selfModified);
        writeMem(k, ea, "y", vy, selfModified);
        return true;
      }
      readMem(k, ea, "x", vx);
      readMem(k, ea, "y", vy);
      if (lll < 4) return writeReg(k, pairs[lll][0], vx) && writeReg(k, pairs[lll][1], vy);
      if (lll < 6) {
        const acc = lll === 4 ? k.a : k.b;
        k.writes[lll === 4 ? "a" : "b"] = true;
        f.get(vx);
        f.op(I64_EXTEND_U);
        f.i64(24n);
        f.op(I64_SHL);
        f.get(vy);
        f.op(I64_EXTEND_U);
        f.op(I64_OR);
        f.i64(16n);
        f.op(I64_SHL);
        f.i64(16n);
        f.op(I64_SHR_S);
        f.i64(MASK56);
        f.op(I64_AND);
        f.set(acc);
        return true;
      }
      return writeReg(k, lll === 6 ? ACC_A : ACC_B, vx) && writeReg(k, lll === 6 ? ACC_B : ACC_A, vy);
    }
  }
  return false;
}
function condition(k, cccc) {
  const f = k.f;
  flushCcr(k);
  const bit = (mask) => {
    f.get(k.sr);
    f.i32(Math.log2(mask));
    f.op(I32_SHR_U);
    f.i32(1);
    f.op(I32_AND);
  };
  const nv = () => {
    bit(N);
    bit(V);
    f.op(I32_NE);
  };
  const not = () => f.op(I32_EQZ);
  switch (cccc) {
    case 0:
      bit(C);
      not();
      break;
    case 8:
      bit(C);
      break;
    case 5:
      bit(E);
      not();
      break;
    case 13:
      bit(E);
      break;
    case 2:
      bit(Z);
      not();
      break;
    case 10:
      bit(Z);
      break;
    case 6:
      bit(L);
      not();
      break;
    case 14:
      bit(L);
      break;
    case 3:
      bit(N);
      not();
      break;
    case 11:
      bit(N);
      break;
    case 1:
      nv();
      not();
      break;
    case 9:
      nv();
      break;
    // NR/NN: (Z + (!U & !E)) == 1 / == 0
    case 12:
    case 4:
      bit(Z);
      bit(U);
      not();
      bit(E);
      not();
      f.op(I32_AND);
      f.op(I32_ADD);
      f.i32(cccc === 12 ? 1 : 0);
      f.op(I32_EQ);
      break;
    // GT/LE: (Z + (N != V)) == 0 / == 1
    case 7:
    case 15:
      bit(Z);
      nv();
      f.op(I32_ADD);
      f.i32(cccc === 7 ? 0 : 1);
      f.op(I32_EQ);
      break;
  }
}
function jumpOp(k, kind, op, ext, at, words) {
  const f = k.f, next = at + words;
  let target, cccc = -1;
  switch (kind) {
    case 1:
      cccc = op >> 12 & 15;
      target = op & 4095;
      break;
    // Jcc xxx
    case 2:
      target = op & 4095;
      break;
    // JMP xxx
    case 3:
    case 4:
    case 13: {
      const mmmrrr = op >> 8 & 63;
      if (kind === 3) cccc = op & 15;
      if (mmmrrr >> 3 === 4) return jumpTo(k, kind === 13, cccc, () => f.get(k.r[mmmrrr & 7]), next);
      if (mmmrrr !== 48 || ext === void 0) return false;
      target = ext;
      break;
    }
    case 12:
      target = op & 4095;
      break;
    // JSR xxx
    case 14:
      cccc = op >> 12 & 15;
      target = op & 4095;
      break;
    // JScc xxx
    case 15: {
      const v = k.tmp64();
      stackSlot(k);
      f.mem(LOAD64, 0);
      f.set(v);
      f.get(v);
      f.i64(24n);
      f.op(I64_SHR_U);
      f.op(I32_WRAP);
      f.i32(16777215);
      f.op(I32_AND);
      f.set(k.pcOut);
      f.get(k.sp);
      f.i32(1);
      f.op(I32_SUB);
      f.set(k.sp);
      f.get(k.sc);
      f.i32(1);
      f.op(I32_SUB);
      f.i32(255);
      f.op(I32_AND);
      f.set(k.sc);
      k.writes.stack = true;
      return true;
    }
    case 5:
    case 6: {
      const disp = (op >> 6 & 15) << 5 | op & 31, offset = disp << 23 >> 23;
      if (kind === 5) {
        cccc = op >> 12 & 15;
        if (offset < 0) return false;
      }
      target = at + offset;
      break;
    }
    case 7:
    case 8:
      if (ext === void 0) return false;
      if (kind === 7) cccc = op & 15;
      target = at + (ext << 8 >> 8);
      break;
    default:
      return false;
  }
  if (target < 0 || target >= k.d.sizeP) return false;
  const t = target;
  return jumpTo(k, kind >= 12, cccc, () => f.i32(t), next);
}
function stackSlot(k) {
  const f = k.f;
  f.get(k.sp);
  f.i32(15);
  f.op(I32_AND);
  f.i32(3);
  f.op(I32_SHL);
  f.i32(k.d.ss);
  f.op(I32_ADD);
}
function jumpTo(k, jsr, cccc, target, next) {
  const f = k.f;
  if (cccc >= 0) {
    condition(k, cccc);
    f.op(IF2, VOID2);
  }
  if (jsr) {
    const slot = k.tmp32();
    k.writes.stack = true;
    f.get(k.sp);
    f.i32(1);
    f.op(I32_ADD);
    f.set(k.sp);
    f.get(k.sc);
    f.i32(1);
    f.op(I32_ADD);
    f.i32(255);
    f.op(I32_AND);
    f.set(k.sc);
    stackSlot(k);
    f.set(slot);
    f.get(slot);
    f.get(slot);
    f.mem(LOAD64, 0);
    f.i64(0xffffffn);
    f.op(I64_AND);
    f.i64(BigInt(next & 16777215) << 24n);
    f.op(I64_OR);
    f.mem(STORE64, 0);
    flushCcr(k);
    f.get(slot);
    f.get(slot);
    f.mem(LOAD64, 0);
    f.i64(0xffffff000000n);
    f.op(I64_AND);
    f.get(k.sr);
    f.op(I64_EXTEND_U);
    f.op(I64_OR);
    f.mem(STORE64, 0);
  }
  target();
  f.set(k.pcOut);
  if (cccc >= 0) {
    f.op(ELSE2);
    f.i32(next);
    f.set(k.pcOut);
    f.op(END2);
  }
  return true;
}
function transferOp(k, kind, op) {
  const f = k.f, d = op >> 3 & 1;
  condition(k, op >> 12 & 15);
  f.op(IF2, VOID2);
  if (kind !== 11) {
    const v = k.tmp64();
    jjj(k, op >> 4 & 7, d);
    f.set(v);
    f.get(v);
    f.set(d ? k.b : k.a);
    k.writes[d ? "b" : "a"] = true;
  }
  if (kind !== 9) {
    f.get(k.r[op >> 8 & 7]);
    f.set(k.r[op & 7]);
    k.writes.r.add(op & 7);
  }
  f.op(END2);
}
function scan(view, d, pc, classify, maxWords) {
  const list = [];
  const end = maxWords ? pc + maxWords : d.sizeP;
  for (let at = pc; at + 2 < d.sizeP && list.length < 48; ) {
    const op = view.getUint32(d.memP + 4 * at, true);
    const kind = classify(op);
    if (kind === 65535) break;
    const jump = kind >> 16 ? kind & 255 : 0, move = jump ? 0 : kind >> 8, alu = jump ? 0 : kind & 255;
    const mmm6 = (op >> 11 & 7) === 6;
    const long = jump ? jump === 7 || jump === 8 || [3, 4, 13].includes(jump) && mmm6 : [2, 3, 4, 5, 8].includes(move) && mmm6;
    const words = long ? 2 : 1;
    if (at + words > end) break;
    list.push({ op, ext: long ? view.getUint32(d.memP + 4 * (at + 1), true) : void 0, words, move, alu, jump });
    at += words;
    if (isJump(jump) || at === end) break;
  }
  return list;
}
function readDesc(view, at) {
  const w = (i) => view.getUint32(at + 4 * i, true);
  return {
    x: w(0),
    y: w(1),
    a: w(2),
    b: w(3),
    r: w(4),
    n: w(5),
    m: w(6),
    mMask: w(7),
    mModulo: w(8),
    sr: w(9),
    pc: w(10),
    ccrAb: w(11),
    ccrAlu: w(12),
    ccrDirty: w(13),
    memX: w(14),
    memY: w(15),
    memP: w(16),
    bridged: w(17),
    sizeXY: w(18),
    sizeP: w(19),
    modeMask: w(20),
    sp: w(21),
    sc: w(22),
    ss: w(23),
    la: w(24),
    lc: w(25),
    lf: w(26)
  };
}
function staticTarget(i, at) {
  const { jump, op, ext } = i;
  switch (jump) {
    case 1:
    case 2:
    case 12:
    case 14:
      return op & 4095;
    case 3:
    case 4:
    case 13:
      return (op >> 8 & 63) === 48 && ext !== void 0 ? ext : null;
    case 5:
    case 6:
      return at + (((op >> 6 & 15) << 5 | op & 31) << 23 >> 23);
    case 7:
    case 8:
      return ext === void 0 ? null : at + (ext << 8 >> 8);
  }
  return null;
}
var Refused = class {
  constructor(block, index) {
    this.block = block;
    this.index = index;
  }
  block;
  index;
};
function discover(view, d, entry, classify, loop) {
  const blocks = /* @__PURE__ */ new Map(), work = [entry];
  while (work.length && blocks.size < 24) {
    const s = work.shift();
    if (blocks.has(s) || s < 0 || s + 2 >= d.sizeP) continue;
    const list = scan(view, d, s, classify, loop && loop.la1 > s ? loop.la1 - s : 0);
    if (!list.length) continue;
    const words = list.reduce((n, i) => n + i.words, 0), next = s + words, last = list[list.length - 1];
    blocks.set(s, { start: s, list, words, next });
    const jump = isJump(last.jump) ? last.jump : 0;
    if (!jump) {
      work.push(loop && next === loop.la1 ? loop.start : next);
      continue;
    }
    const target = staticTarget(last, next - last.words);
    if (target !== null) work.push(target);
    if ([1, 3, 5, 7, 12, 13, 14].includes(jump)) work.push(next);
  }
  return [...blocks.values()];
}
function lowerInstruction(k, i, exitBefore, selfModified) {
  const f = k.f, { op, ext, move, alu } = i;
  if ((move === 12 || move === 13) && !alu) return true;
  if (move === 12 || move === 13) {
    condition(k, op >> 8 & 15);
    f.op(IF2, VOID2);
    const backup = k.tmp32();
    if (move === 12) {
      f.get(k.sr);
      f.i32(255);
      f.op(I32_AND);
      f.set(backup);
    }
    const r2 = aluOp(k, alu, op);
    if (r2 === false) return false;
    if (r2) {
      f.get(r2.value);
      f.set(r2.d ? k.b : k.a);
      k.writes[r2.d ? "b" : "a"] = true;
    }
    if (move === 12) {
      f.get(k.sr);
      f.i32(16776960);
      f.op(I32_AND);
      f.get(backup);
      f.op(I32_OR);
      f.set(k.sr);
      f.i32(0);
      f.set(k.dirty);
      k.writes.ccr = true;
    }
    f.op(END2);
    return true;
  }
  if (move === 0) {
    const r2 = aluOp(k, alu, op);
    if (r2 === false) return false;
    if (r2) {
      f.get(r2.value);
      f.set(r2.d ? k.b : k.a);
      k.writes[r2.d ? "b" : "a"] = true;
    }
    return true;
  }
  const preA = k.tmp64(), preB = k.tmp64();
  let r = null;
  const ok = moveOp(k, move, op, ext, exitBefore, selfModified, () => {
    if (alu) {
      f.get(k.a);
      f.set(preA);
      f.get(k.b);
      f.set(preB);
    }
    r = aluOp(k, alu, op);
    return r !== false;
  });
  if (!ok || r === false) return false;
  const res = r;
  if (res) {
    const acc = res.d ? k.b : k.a, pre = res.d ? preB : preA;
    k.writes[res.d ? "b" : "a"] = true;
    f.get(res.value);
    f.get(pre);
    f.op(I64_NE, IF2, VOID2);
    f.get(res.value);
    f.set(acc);
    f.op(END2);
  }
  return true;
}
function lowerRegion(view, d, blocks) {
  const lo = Math.min(...blocks.map((b) => b.start)), hi = Math.max(...blocks.map((b) => b.next));
  const k = new Block(d, view, lo, hi - lo), f = k.f, n = blocks.length, BUDGET = 0;
  const selfModified = f.local(I32), la1 = f.local(I32);
  f.op(BLOCK, VOID2, LOOP, VOID2);
  for (let i = 0; i < n; i++) f.op(BLOCK, VOID2);
  for (let i = 0; i < n; i++) {
    f.get(k.pcOut);
    f.i32(blocks[i].start);
    f.op(I32_EQ, BR_IF, i);
  }
  f.op(BR, n + 1);
  const addDone = (count) => {
    if (count) {
      f.get(k.done);
      f.i32(count);
      f.op(I32_ADD);
      f.set(k.done);
    }
  };
  for (let b = 0; b < n; b++) {
    f.op(END2);
    const { start, list, next } = blocks[b], toExit = n - b, toDispatch = n - 1 - b;
    k.resetTemps();
    let at = start;
    for (const i of list) for (const word of i.ext === void 0 ? [i.op] : [i.op, i.ext]) {
      f.i32(0);
      f.mem(LOAD32, d.memP + 4 * at++);
      f.i32(word);
      f.op(I32_NE, BR_IF, toExit);
    }
    f.get(BUDGET);
    f.get(k.done);
    f.op(I32_SUB);
    f.i32(list.length);
    f.op(I32_LT_S, BR_IF, toExit);
    if (next - start > 1) {
      f.get(la1);
      f.i32(start);
      f.op(I32_GT_U);
      f.get(la1);
      f.i32(next);
      f.op(I32_LT_U);
      f.op(I32_AND, BR_IF, toExit);
    }
    at = start;
    let jumped = false;
    for (let j = 0; j < list.length; j++) {
      const i = list[j], here = at;
      at += i.words;
      k.resetTemps();
      if (i.jump >= 9 && i.jump <= 11) {
        transferOp(k, i.jump, i.op);
        continue;
      }
      if (i.jump === 16 || i.jump === 17) {
        const r = shiftOp(k, i.jump === 16, i.op & 1, i.op >> 7 & 1, i.op >> 1 & 63);
        if (!r) throw new Refused(b, j);
        f.get(r.value);
        f.set(r.d ? k.b : k.a);
        k.writes[r.d ? "b" : "a"] = true;
        continue;
      }
      if (i.jump) {
        if (j !== list.length - 1 || !jumpOp(k, i.jump, i.op, i.ext, here, i.words)) throw new Refused(b, j);
        jumped = true;
        continue;
      }
      const exitBefore = () => {
        addDone(j);
        f.i32(here);
        f.set(k.pcOut);
        f.op(BR, toExit + 1);
      };
      if (!lowerInstruction(k, i, exitBefore, selfModified)) throw new Refused(b, j);
      if (k.writesMemory) {
        f.get(selfModified);
        f.op(IF2, VOID2);
        addDone(j + 1);
        f.i32(at);
        f.set(k.pcOut);
        f.op(BR, toExit + 1);
        f.op(END2);
      }
    }
    if (!jumped) {
      f.i32(next);
      f.set(k.pcOut);
    }
    addDone(list.length);
    {
      f.get(k.pcOut);
      f.get(la1);
      f.op(I32_EQ, IF2, VOID2);
      f.get(k.lc);
      f.i32(1);
      f.op(I32_LE_S, BR_IF, toExit + 1);
      f.get(k.lc);
      f.i32(1);
      f.op(I32_SUB);
      f.set(k.lc);
      k.writes.lc = true;
      stackSlot(k);
      f.mem(LOAD64, 0);
      f.i64(24n);
      f.op(I64_SHR_U);
      f.op(I32_WRAP);
      f.i32(16777215);
      f.op(I32_AND);
      f.set(k.pcOut);
      f.op(END2);
    }
    f.op(BR, toDispatch);
  }
  f.op(END2, END2);
  return assembleRegion(k, d, la1);
}
function assembleRegion(k, d, la1) {
  const out = new Fn(1), regs = k, u = k.used, R = regs.regs;
  out.types.push(...k.f.types);
  const x = out.local(I64);
  const fail = () => {
    out.i32(-1);
    out.op(RETURN, END2);
  };
  out.i32(0);
  out.mem(LOAD32, d.sr);
  out.i32(d.modeMask);
  out.op(I32_AND);
  out.i32(k.s1 ? SR_S1 : 0);
  out.op(I32_NE, IF2, VOID2);
  fail();
  out.i32(0);
  out.mem(LOAD32, d.la);
  out.i32(1);
  out.op(I32_ADD);
  out.i32(-1);
  out.i32(0);
  out.mem(LOAD32, d.sr);
  out.i32(d.lf);
  out.op(I32_AND);
  out.op(SELECT2);
  out.set(la1);
  for (const [i, g] of k.agu) {
    const m = d.m + 4 * i;
    if (g.mode === "wrap") {
      out.i32(0);
      out.mem(LOAD32, m);
      out.i32(g.m);
      out.op(I32_NE, IF2, VOID2);
      fail();
      continue;
    }
    out.i32(0);
    out.mem(LOAD32, m);
    out.i32(65535);
    out.op(I32_AND);
    if (g.mode === "linear") {
      out.i32(65535);
      out.op(I32_NE, IF2, VOID2);
      fail();
      continue;
    }
    out.i32(1);
    out.op(I32_SUB);
    out.i32(32767);
    out.op(I32_GE_U, IF2, VOID2);
    fail();
    out.load(LOAD32, m, g.lm);
    out.load(LOAD32, d.mMask + 4 * i, g.lmask);
    out.load(LOAD32, d.mModulo + 4 * i, g.lmod);
  }
  const pairIn = (at, lo, hi) => {
    out.i32(0);
    out.mem(LOAD64, at);
    out.set(x);
    out.get(x);
    out.op(I32_WRAP);
    out.i32(16777215);
    out.op(I32_AND);
    out.set(lo);
    out.get(x);
    out.i64(24n);
    out.op(I64_SHR_U);
    out.op(I32_WRAP);
    out.i32(16777215);
    out.op(I32_AND);
    out.set(hi);
  };
  if (u.has("x")) pairIn(d.x, R.x0, R.x1);
  if (u.has("y")) pairIn(d.y, R.y0, R.y1);
  if (u.has("a")) out.load(LOAD64, d.a, R.a);
  if (u.has("b")) out.load(LOAD64, d.b, R.b);
  if (u.has("sr")) out.load(LOAD32, d.sr, R.sr);
  if (u.has("ccr")) {
    out.load(LOAD64, d.ccrAlu, R.alu);
    out.load(LOAD8U, d.ccrAb, R.ab);
    out.load(LOAD32, d.ccrDirty, R.dirty);
  }
  if (u.has("stack")) {
    out.load(LOAD32, d.sp, R.sp);
    out.load(LOAD8U, d.sc, R.sc);
  }
  if (u.has("lc")) out.load(LOAD32, d.lc, R.lc);
  const r = k.r, n = k.n;
  for (let i = 0; i < 8; i++) {
    if (u.has("r" + i)) out.load(LOAD32, d.r + 4 * i, r[i]);
    if (u.has("n" + i)) out.load(LOAD32, d.n + 4 * i, n[i]);
  }
  out.load(LOAD32, d.pc, k.pcOut);
  for (const b of k.f.bytes) out.bytes.push(b);
  const pairOut = (hi, lo, at) => {
    out.i32(0);
    out.get(hi);
    out.op(I64_EXTEND_U);
    out.i64(24n);
    out.op(I64_SHL);
    out.get(lo);
    out.op(I64_EXTEND_U);
    out.op(I64_OR);
    out.mem(STORE64, at);
  };
  if (k.writes.x) pairOut(R.x1, R.x0, d.x);
  if (k.writes.y) pairOut(R.y1, R.y0, d.y);
  if (k.writes.a) out.store(STORE64, d.a, R.a);
  if (k.writes.b) out.store(STORE64, d.b, R.b);
  if (u.has("sr")) out.store(STORE32, d.sr, R.sr);
  if (k.writes.ccr) {
    out.store(STORE64, d.ccrAlu, R.alu);
    out.store(STORE8, d.ccrAb, R.ab);
    out.store(STORE32, d.ccrDirty, R.dirty);
  }
  if (k.writes.stack) {
    out.store(STORE32, d.sp, R.sp);
    out.store(STORE8, d.sc, R.sc);
  }
  if (k.writes.lc) out.store(STORE32, d.lc, R.lc);
  for (const i of k.writes.r) out.store(STORE32, d.r + 4 * i, r[i]);
  for (const i of k.writes.n) out.store(STORE32, d.n + 4 * i, n[i]);
  out.store(STORE32, d.pc, k.pcOut);
  out.get(k.done);
  return out;
}
function compileRegion(memory, descAt, pc, classify) {
  const view = new DataView(memory.buffer), d = readDesc(view, descAt);
  const sr = view.getUint32(d.sr, true);
  const loop = sr & d.lf ? {
    la1: view.getUint32(d.la, true) + 1,
    start: Number(view.getBigUint64(d.ss + 8 * (view.getUint32(d.sp, true) & 15), true) >> 24n & 0xffffffn)
  } : null;
  let blocks = discover(view, d, pc, classify, loop);
  for (let attempt = 0; attempt < 32 && blocks.length && blocks[0].start === pc; attempt++) {
    try {
      const fn = lowerRegion(view, d, blocks);
      return { fn, starts: blocks.map((b) => b.start) };
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      const b = blocks[error.block];
      if (error.index === 0) {
        blocks = blocks.filter((_, i) => i !== error.block);
        continue;
      }
      b.list = b.list.slice(0, error.index);
      b.words = b.list.reduce((n, i) => n + i.words, 0);
      b.next = b.start + b.words;
    }
  }
  return null;
}
function createDspJit() {
  const stats = { compiled: 0, reused: 0, refused: 0, generatedBytes: 0, compileMs: 0 };
  const byEntry = /* @__PURE__ */ new Map(), regions = /* @__PURE__ */ new WeakMap();
  return {
    stats,
    options: {
      defussDspCompile(memory, desc, pc, classify) {
        const hit = byEntry.get(pc);
        if (hit) {
          stats.reused++;
          return hit.run;
        }
        const t = performance.now();
        const region = compileRegion(memory, desc, pc, classify);
        if (!region) {
          stats.refused++;
          return null;
        }
        const bytes = moduleBytes(region.fn, memory.buffer instanceof SharedArrayBuffer);
        const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), { e: { m: memory } });
        const entry = { run: instance.exports.run, starts: region.starts };
        regions.set(entry.run, entry);
        for (const start of entry.starts) if (!byEntry.has(start)) byEntry.set(start, entry);
        stats.compiled++;
        stats.generatedBytes += bytes.length;
        stats.compileMs += performance.now() - t;
        return entry.run;
      },
      /** A holder dropped the region (changed code or modes): later compiles at its block starts start fresh. */
      defussDspRelease(run) {
        const entry = regions.get(run);
        if (entry) {
          for (const start of entry.starts) if (byEntry.get(start) === entry) byEntry.delete(start);
        }
      }
    }
  };
}

// src/rate.ts
var TAPS = 96;
var PHASES = 512;
var delay = (TAPS - 1) / 2;
var tableCache = /* @__PURE__ */ new Map();
function coefficients(inputRate, outputRate) {
  const key = `${inputRate}/${outputRate}`;
  const saved = tableCache.get(key);
  if (saved) return saved;
  const table = new Float32Array(TAPS * PHASES);
  const cutoff = 0.94 * Math.min(1, outputRate / inputRate);
  for (let p = 0; p < PHASES; p++) {
    let sum = 0;
    for (let k = 0; k < TAPS; k++) {
      const x = k - delay + p / PHASES;
      const window = 0.42 - 0.5 * Math.cos(2 * Math.PI * k / (TAPS - 1)) + 0.08 * Math.cos(4 * Math.PI * k / (TAPS - 1));
      const weight = window * (x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x));
      table[p * TAPS + k] = weight;
      sum += weight;
    }
    for (let k = 0; k < TAPS; k++) table[p * TAPS + k] /= sum;
  }
  if (tableCache.size >= 8) tableCache.delete(tableCache.keys().next().value);
  tableCache.set(key, table);
  return table;
}
var RateConverter = class {
  constructor(inputRate, outputRate) {
    this.inputRate = inputRate;
    this.outputRate = outputRate;
    if (![inputRate, outputRate].every((x) => Number.isSafeInteger(x) && x >= 8e3 && x <= 192e3)) throw new RangeError("Unsupported PCM rate");
    this.table = inputRate === outputRate ? new Float32Array(0) : coefficients(inputRate, outputRate);
    this.groupDelaySeconds = inputRate === outputRate ? 0 : delay / inputRate;
  }
  inputRate;
  outputRate;
  phase = 0;
  cursor = 0;
  table;
  // Double mapping keeps the convolution inner loop contiguous at the ring boundary.
  l = new Float32Array(TAPS * 2);
  r = new Float32Array(TAPS * 2);
  groupDelaySeconds;
  render(left, right, offset, count, pull) {
    while (count > 0) {
      const n = Math.min(count, 512, Math.max(1, Math.floor(2048 * this.outputRate / this.inputRate)));
      if (this.inputRate === this.outputRate) {
        const pcm = pull(n);
        for (let i = 0; i < n; i++) {
          left[offset + i] = pcm[2 * i];
          right[offset + i] = pcm[2 * i + 1];
        }
      } else {
        const needed = Math.floor((this.phase + n * this.inputRate) / this.outputRate);
        const pcm = needed ? pull(needed) : null;
        const table = this.table, hl = this.l, hr = this.r, inputRate = this.inputRate, outputRate = this.outputRate;
        let at = 0, phase = this.phase, cursor = this.cursor;
        for (let i = 0; i < n; i++) {
          phase += inputRate;
          while (phase >= outputRate) {
            phase -= outputRate;
            if (--cursor < 0) cursor = TAPS - 1;
            hl[cursor] = hl[cursor + TAPS] = pcm[at++];
            hr[cursor] = hr[cursor + TAPS] = pcm[at++];
          }
          const base = TAPS * Math.floor(phase * PHASES / outputRate);
          let l = 0, r = 0;
          for (let k = 0; k < TAPS; k += 16) {
            const t = base + k, h = cursor + k;
            let w = table[t];
            l += w * hl[h];
            r += w * hr[h];
            w = table[t + 1];
            l += w * hl[h + 1];
            r += w * hr[h + 1];
            w = table[t + 2];
            l += w * hl[h + 2];
            r += w * hr[h + 2];
            w = table[t + 3];
            l += w * hl[h + 3];
            r += w * hr[h + 3];
            w = table[t + 4];
            l += w * hl[h + 4];
            r += w * hr[h + 4];
            w = table[t + 5];
            l += w * hl[h + 5];
            r += w * hr[h + 5];
            w = table[t + 6];
            l += w * hl[h + 6];
            r += w * hr[h + 6];
            w = table[t + 7];
            l += w * hl[h + 7];
            r += w * hr[h + 7];
            w = table[t + 8];
            l += w * hl[h + 8];
            r += w * hr[h + 8];
            w = table[t + 9];
            l += w * hl[h + 9];
            r += w * hr[h + 9];
            w = table[t + 10];
            l += w * hl[h + 10];
            r += w * hr[h + 10];
            w = table[t + 11];
            l += w * hl[h + 11];
            r += w * hr[h + 11];
            w = table[t + 12];
            l += w * hl[h + 12];
            r += w * hr[h + 12];
            w = table[t + 13];
            l += w * hl[h + 13];
            r += w * hr[h + 13];
            w = table[t + 14];
            l += w * hl[h + 14];
            r += w * hr[h + 14];
            w = table[t + 15];
            l += w * hl[h + 15];
            r += w * hr[h + 15];
          }
          left[offset + i] = l;
          right[offset + i] = r;
        }
        this.phase = phase;
        this.cursor = cursor;
      }
      offset += n;
      count -= n;
    }
  }
};

// src/device.ts
var devices = {
  jp8000: { id: 4, name: "je8086", hash: "d2c7f2ccf457553c5c05b2095a187f700e481c67a4bbde1ef793f5241f7d3061" },
  "virus-b": { id: 0, name: "osirus", hash: "7cced72a1465feca71163117934082386da5799eedd48150be2fa6e00962242f" }
};
async function readWasm(url) {
  if (url.protocol === "file:" && typeof process !== "undefined" && process.versions.node) {
    const fs = await import("node:fs/promises");
    return fs.readFile(url);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load engine (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}
async function identifyFirmware(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== 524288) throw new Error("Expected a 512 KiB JP-8000 or Virus B flash image");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
  const hex = Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("");
  if (devices.jp8000.hash === hex) return "jp8000";
  if (devices["virus-b"].hash === hex) return "virus-b";
  throw new Error(`Unrecognized firmware revision (${hex.slice(0, 12)}). See the supported firmware table.`);
}
async function openDevice(model, firmware, outputRate, assets, mode = "jit") {
  if (model === "nord2x") throw new Error("Nord Lead 2X has no qualified JIT backend in this release");
  if (mode !== "jit" && mode !== "interpreter" && !(model === "jp8000" && mode === "desktop-jit")) throw new RangeError("Unsupported execution mode");
  if (!Number.isSafeInteger(outputRate) || outputRate < 8e3 || outputRate > 192e3) throw new RangeError("Unsupported output rate");
  const owned = new Uint8Array(firmware);
  if (await identifyFirmware(owned) !== model) throw new Error("Firmware belongs to a different instrument");
  const def = devices[model];
  const [factory, wasmBinary] = await Promise.all([
    import(new URL(`${def.name}_engine.mjs`, assets).href),
    readWasm(new URL(`${def.name}_engine.wasm`, assets))
  ]);
  const esp = model === "jp8000" && mode !== "interpreter" ? createEspJit(mode === "desktop-jit" ? "desktop" : "cycle") : void 0;
  const dsp = model === "virus-b" && mode === "jit" ? createDspJit() : void 0;
  const mod = await factory.default({ wasmBinary, noInitialRun: true, print() {
  }, ...esp?.options, ...dsp?.options });
  if (model === "virus-b") {
    if (mode === "jit" && !mod._va_virus_jit_mode) throw new Error("Virus engine lacks its JIT entry point");
    mod._va_virus_jit_mode?.(mode === "jit" ? 1 : 0);
  }
  const handle = mod._gmr_create(def.id, outputRate);
  if (!handle) throw new Error("Device allocation failed");
  const pointers = [];
  function alloc(size) {
    const ptr = mod._malloc(size);
    if (!ptr) throw new Error("Wasm allocation failed");
    pointers.push(ptr);
    return ptr;
  }
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    for (const ptr of pointers) mod._free(ptr);
    mod._gmr_destroy(handle);
  }
  try {
    let pull2 = function(count) {
      const code2 = mod._gmr_process(handle, 0, pcmAt, count, midiAt, pending, 0, 0, 0);
      if (code2 !== 0) throw new Error(`Device render failed (${code2})`);
      pending = 0;
      nativeFrames += count;
      if (!outView || outView.buffer !== mod.HEAPF32.buffer) outView = new Float32Array(mod.HEAPF32.buffer, pcmAt, 4096);
      return outView;
    };
    var pull = pull2;
    const rom = alloc(owned.length);
    mod.HEAPU8.set(owned, rom);
    const code = mod._gmr_load_rom(handle, rom, owned.length);
    mod._free(rom);
    pointers.pop();
    if (code !== 0 || !mod._gmr_is_valid(handle)) throw new Error(`Device boot failed (${code})`);
    const nativeRate = mod._gmr_get_samplerate(handle);
    const rate = new RateConverter(nativeRate, outputRate);
    const midiCapacity = 1024 * 1024;
    const midiAt = alloc(midiCapacity), pcmAt = alloc(2048 * 2 * 4);
    let pending = 0, nativeFrames = 0, outView;
    return {
      midi(packet) {
        if (closed) throw new Error("Device closed");
        if (packet.byteLength > midiCapacity - pending) throw new RangeError("Native MIDI queue full");
        mod.HEAPU8.set(packet, midiAt + pending);
        pending += packet.byteLength;
      },
      render(left, right, offset, count) {
        if (closed) throw new Error("Device closed");
        if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || offset < 0 || count < 0 || offset + count > Math.min(left.length, right.length)) throw new RangeError("Invalid stereo render range");
        rate.render(left, right, offset, count, pull2);
      },
      stats() {
        const e = esp?.stats;
        return {
          nativeRate,
          nativeFrames,
          outputRate,
          srcDelaySeconds: rate.groupDelaySeconds,
          desktopTiming: mode === "desktop-jit" ? 1 : 0,
          jitEnabled: mode === "interpreter" ? 0 : 1,
          jitCacheHits: e?.cacheHits ?? 0,
          jitModules: e?.compiled ?? mod._va_virus_jit_stat?.(0) ?? 0,
          jitCompiledFrames: e?.compiledFrames ?? 0,
          jitFallbackFrames: e?.interpretedFrames ?? 0,
          jitCompiledInstructions: mod._va_virus_jit_stat?.(1) ?? 0,
          jitMultiplyInstructions: mod._va_virus_jit_stat?.(4) ?? 0,
          jitIdleInstructions: mod._va_virus_jit_stat?.(3) ?? 0,
          jitInterpreterInstructions: mod._va_virus_jit_stat?.(2) ?? 0,
          jitUnsupported: e?.unsupported ?? 0,
          jitBytes: e?.generatedBytes ?? mod._va_virus_jit_stat?.(5) ?? 0,
          jitCompileMs: e?.compileMs ?? mod._va_virus_jit_stat?.(6) ?? 0,
          // VERIFIED: jitRegion* count the DSP56300 region compiler (src/jit/dsp563.ts); the counters above keep the per-instruction translator's.
          jitRegions: dsp?.stats.compiled ?? 0,
          jitRegionInstructions: mod._va_virus_jit_stat?.(8) ?? 0,
          jitRegionBytes: dsp?.stats.generatedBytes ?? 0,
          jitRegionCompileMs: dsp?.stats.compileMs ?? 0
        };
      },
      close
    };
  } catch (error) {
    close();
    throw error;
  }
}

// src/transport/offline.ts
var OfflineVaSynth = class _OfflineVaSynth extends Session {
  constructor(device, preroll, sampleRate) {
    super(device, preroll);
    this.sampleRate = sampleRate;
  }
  sampleRate;
  /** Seconds since musical frame zero, after any explicit preroll. */
  scheduleTimed(events) {
    this.schedule(secondsToFrames(events, this.sampleRate));
  }
  static async open(options) {
    const { model, firmware, sampleRate, mode } = options;
    if (!Number.isSafeInteger(sampleRate) || sampleRate < 8e3 || sampleRate > 192e3) throw new RangeError("Unsupported output rate");
    const preroll = validatePreroll(options.prerollFrames ?? 0, sampleRate);
    const synth = new _OfflineVaSynth(await openDevice(model, firmware, sampleRate, assetURL(options.assetBase), mode), preroll, sampleRate);
    try {
      if (options.initialEvents) synth.schedule(options.initialEvents);
      return synth;
    } catch (error) {
      synth.close();
      throw error;
    }
  }
  render(frames) {
    if (!Number.isSafeInteger(frames) || frames < 0 || frames > 1073741823) throw new RangeError("Invalid frame count");
    const left = new Float32Array(frames), right = new Float32Array(frames);
    this.renderInto(left, right);
    return { left, right };
  }
};

// demo/score.ts
var phrase = [
  65,
  0,
  68,
  72,
  0,
  68,
  77,
  0,
  65,
  0,
  72,
  68,
  75,
  0,
  72,
  0,
  61,
  0,
  65,
  68,
  73,
  0,
  68,
  0,
  63,
  0,
  67,
  70,
  75,
  70,
  67,
  0
];
var noteKeys = new Map(
  Object.entries({
    KeyA: 0,
    KeyW: 1,
    KeyS: 2,
    KeyE: 3,
    KeyD: 4,
    KeyF: 5,
    KeyT: 6,
    KeyG: 7,
    KeyY: 8,
    KeyH: 9,
    KeyU: 10,
    KeyJ: 11,
    KeyK: 12,
    KeyO: 13,
    KeyL: 14
  })
);
function score(sampleRate, bpm, velocity, firstFrame) {
  if (!Number.isInteger(sampleRate) || sampleRate < 8e3 || !Number.isFinite(bpm) || bpm < 60 || bpm > 200 || !Number.isInteger(velocity) || velocity < 1 || velocity > 127 || !Number.isSafeInteger(firstFrame) || firstFrame < 0)
    throw new RangeError("Invalid phrase settings");
  const step = sampleRate * 60 / bpm / 4;
  const events = [];
  phrase.forEach((note, i) => {
    if (!note) return;
    const accent = i % 4 === 0 ? velocity : Math.max(1, Math.round(velocity * 0.84));
    events.push(
      {
        frame: firstFrame + Math.round(i * step),
        bytes: Uint8Array.of(144, note, accent)
      },
      {
        frame: firstFrame + Math.round((i + 0.76) * step),
        bytes: Uint8Array.of(128, note, 0)
      }
    );
  });
  return { events, step, frames: Math.round(phrase.length * step) };
}

// demo/render-worker.ts
self.onmessage = async ({ data }) => {
  let synth;
  try {
    const { sampleRate, bpm, velocity } = data;
    synth = await OfflineVaSynth.open({
      model: data.model,
      firmware: data.firmware,
      sampleRate,
      assetBase: new URL(data.assetBase),
      mode: data.mode
    });
    const start = Math.round(sampleRate * 0.1);
    const pattern = score(sampleRate, bpm, velocity, start);
    await synth.schedule([
      { frame: 0, bytes: Uint8Array.of(192, data.program - 1) },
      { frame: 0, bytes: Uint8Array.of(176, 1, data.modulation) },
      ...pattern.events
    ]);
    const length = start + pattern.frames + sampleRate * 2;
    const left = new Float32Array(length), right = new Float32Array(length);
    for (let offset = 0; offset < length; ) {
      const count = Math.min(8192, length - offset);
      const chunk = await synth.render(count);
      left.set(chunk.left, offset);
      right.set(chunk.right, offset);
      offset += count;
      if (offset === count || offset % 32768 === 0)
        self.postMessage({ progress: offset / length });
    }
    globalThis.postMessage({ left: left.buffer, right: right.buffer }, { transfer: [left.buffer, right.buffer] });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error)
    });
  } finally {
    await synth?.close();
  }
};
