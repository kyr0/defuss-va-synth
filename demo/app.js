var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err2) => function __init() {
  if (err2) throw err2[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err2 = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// node_modules/ringbuf.js/dist/index.mjs
var RingBuffer;
var init_dist = __esm({
  "node_modules/ringbuf.js/dist/index.mjs"() {
    RingBuffer = class {
      /** Allocate the SharedArrayBuffer for a RingBuffer, based on the type and
       * capacity required
       * @param capacity The number of elements the ring buffer will be
       * able to hold.
       * @param type A typed array constructor, the type that this ring
       * buffer will hold.
       * @return A SharedArrayBuffer of the right size.
       */
      static getStorageForCapacity(capacity, type) {
        if (!type.BYTES_PER_ELEMENT) {
          throw TypeError("Pass in an ArrayBuffer subclass");
        }
        const bytes = 8 + (capacity + 1) * type.BYTES_PER_ELEMENT;
        return new SharedArrayBuffer(bytes);
      }
      /**
       * @param sab A SharedArrayBuffer obtained by calling
       * {@link RingBuffer.getStorageForCapacity}.
       * @param type A typed array constructor, the type that this ring
       * buffer will hold.
       */
      constructor(sab, type) {
        if (type.BYTES_PER_ELEMENT === void 0) {
          throw TypeError("Pass a concrete typed array class as second argument");
        }
        this._type = type;
        this._capacity = (sab.byteLength - 8) / type.BYTES_PER_ELEMENT;
        this.buf = sab;
        this.write_ptr = new Uint32Array(this.buf, 0, 1);
        this.read_ptr = new Uint32Array(this.buf, 4, 1);
        this.storage = new type(this.buf, 8, this._capacity);
      }
      /**
       * @return the type of the underlying ArrayBuffer for this RingBuffer. This
       * allows implementing crude type checking.
       */
      type() {
        return this._type.name;
      }
      /**
       * Push elements to the ring buffer.
       * @param elements A typed array of the same type as passed in the ctor, to be written to the queue.
       * @param length If passed, the maximum number of elements to push.
       * If not passed, all elements in the input array are pushed.
       * @param offset If passed, a starting index in elements from which
       * the elements are read. If not passed, elements are read from index 0.
       * @return the number of elements written to the queue.
       */
      push(elements2, length, offset = 0) {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        if ((wr + 1) % this._storage_capacity() === rd) {
          return 0;
        }
        const len = length !== void 0 ? length : elements2.length;
        const to_write = Math.min(this._available_write(rd, wr), len);
        const first_part = Math.min(this._storage_capacity() - wr, to_write);
        const second_part = to_write - first_part;
        this._copy(elements2, offset, this.storage, wr, first_part);
        this._copy(elements2, offset + first_part, this.storage, 0, second_part);
        Atomics.store(
          this.write_ptr,
          0,
          (wr + to_write) % this._storage_capacity()
        );
        return to_write;
      }
      /**
       * Write bytes to the ring buffer using callbacks. This create wrapper
       * objects and can GC, so it's best to no use this variant from a real-time
       * thread such as an AudioWorklerProcessor `process` method.
       * The callback is passed two typed arrays of the same type, to be filled.
       * This allows skipping copies if the API that produces the data writes is
       * passed arrays to write to, such as `AudioData.copyTo`.
       * @param amount The maximum number of elements to write to the ring
       * buffer. If amount is more than the number of slots available for writing,
       * then the number of slots available for writing will be made available: no
       * overwriting of elements can happen.
       * @param cb A callback with two parameters, that are two typed
       * array of the correct type, in which the data need to be copied. If the
       * callback doesn't return anything, it is assumed all the elements
       * have been written to. Otherwise, it is assumed that the returned number is
       * the number of elements that have been written to, and those elements have
       * been written started at the beginning of the requested buffer space.
       *
       * @return The number of elements written to the queue.
       */
      writeCallback(amount, cb) {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        if ((wr + 1) % this._storage_capacity() === rd) {
          return 0;
        }
        const to_write = Math.min(this._available_write(rd, wr), amount);
        const first_part = Math.min(this._storage_capacity() - wr, to_write);
        const second_part = to_write - first_part;
        const first_part_buf = new this._type(
          this.storage.buffer,
          8 + wr * this.storage.BYTES_PER_ELEMENT,
          first_part
        );
        const second_part_buf = new this._type(
          this.storage.buffer,
          8 + 0,
          second_part
        );
        const written = cb(first_part_buf, second_part_buf) || to_write;
        Atomics.store(this.write_ptr, 0, (wr + written) % this._storage_capacity());
        return written;
      }
      /**
       * Write bytes to the ring buffer using a callback.
       *
       * This allows skipping copies if the API that produces the data writes is
       * passed arrays to write to, such as `AudioData.copyTo`.
       *
       * @param amount The maximum number of elements to write to the ring
       * buffer. If amount is more than the number of slots available for writing,
       * then the number of slots available for writing will be made available: no
       * overwriting of elements can happen.
       * @param cb A callback with five parameters:
       *
       * (1) The internal storage of the ring buffer as a typed array
       * (2) An offset to start writing from
       * (3) A number of elements to write at this offset
       * (4) Another offset to start writing from
       * (5) A number of elements to write at this second offset
       *
       * If the callback doesn't return anything, it is assumed all the elements
       * have been written to. Otherwise, it is assumed that the returned number is
       * the number of elements that have been written to, and those elements have
       * been written started at the beginning of the requested buffer space.
       * @return The number of elements written to the queue.
       */
      writeCallbackWithOffset(amount, cb) {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        if ((wr + 1) % this._storage_capacity() === rd) {
          return 0;
        }
        const to_write = Math.min(this._available_write(rd, wr), amount);
        const first_part = Math.min(this._storage_capacity() - wr, to_write);
        const second_part = to_write - first_part;
        const written = cb(this.storage, wr, first_part, 0, second_part) || to_write;
        Atomics.store(this.write_ptr, 0, (wr + written) % this._storage_capacity());
        return written;
      }
      /**
       * Read up to `elements.length` elements from the ring buffer. `elements` is a typed
       * array of the same type as passed in the ctor.
       * Returns the number of elements read from the queue, they are placed at the
       * beginning of the array passed as parameter.
       * @param elements An array in which the elements read from the
       * queue will be written, starting at the beginning of the array.
       * @param length If passed, the maximum number of elements to pop. If
       * not passed, up to elements.length are popped.
       * @param offset If passed, an index in elements in which the data is
       * written to. `elements.length - offset` must be greater or equal to
       * `length`.
       * @return The number of elements read from the queue.
       */
      pop(elements2, length, offset = 0) {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        if (wr === rd) {
          return 0;
        }
        const len = length !== void 0 ? length : elements2.length;
        const to_read = Math.min(this._available_read(rd, wr), len);
        const first_part = Math.min(this._storage_capacity() - rd, to_read);
        const second_part = to_read - first_part;
        this._copy(this.storage, rd, elements2, offset, first_part);
        this._copy(this.storage, 0, elements2, offset + first_part, second_part);
        Atomics.store(this.read_ptr, 0, (rd + to_read) % this._storage_capacity());
        return to_read;
      }
      /**
       * @return True if the ring buffer is empty false otherwise. This can be late
       * on the reader side: it can return true even if something has just been
       * pushed.
       */
      empty() {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        return wr === rd;
      }
      /**
       * @return True if the ring buffer is full, false otherwise. This can be late
       * on the write side: it can return true when something has just been popped.
       */
      full() {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        return (wr + 1) % this._storage_capacity() === rd;
      }
      /**
       * @return The usable capacity for the ring buffer: the number of elements
       * that can be stored.
       */
      capacity() {
        return this._capacity - 1;
      }
      /**
       * @return The number of elements available for reading. This can be late, and
       * report less elements that is actually in the queue, when something has just
       * been enqueued.
       */
      availableRead() {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        return this._available_read(rd, wr);
      }
      /**
       * Compatibility alias for availableRead().
       *
       * @return The number of elements available for reading. This can be late, and
       * report less elements that is actually in the queue, when something has just
       * been enqueued.
       *
       * @deprecated
       */
      available_read() {
        return this.availableRead();
      }
      /**
       * @return The number of elements available for writing. This can be late, and
       * report less elements that is actually available for writing, when something
       * has just been dequeued.
       */
      availableWrite() {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        return this._available_write(rd, wr);
      }
      /**
       * Compatibility alias for availableWrite.
       *
       * @return The number of elements available for writing. This can be late, and
       * report less elements that is actually available for writing, when something
       * has just been dequeued.
       *
       * @deprecated
       */
      available_write() {
        return this.availableWrite();
      }
      // private methods //
      /**
       * @return Number of elements available for reading, given a read and write
       * pointer.
       * @private
       */
      _available_read(rd, wr) {
        return (wr + this._storage_capacity() - rd) % this._storage_capacity();
      }
      /**
       * @return Number of elements available from writing, given a read and write
       * pointer.
       * @private
       */
      _available_write(rd, wr) {
        return this.capacity() - this._available_read(rd, wr);
      }
      /**
       * @return The size of the storage for elements not accounting the space for
       * the index, counting the empty slot.
       * @private
       */
      _storage_capacity() {
        return this._capacity;
      }
      /**
       * Copy `size` elements from `input`, starting at offset `offset_input`, to
       * `output`, starting at offset `offset_output`.
       * @param input The array to copy from
       * @param offset_input The index at which to start the copy
       * @param output The array to copy to
       * @param offset_output The index at which to start copying the elements to
       * @param size The number of elements to copy
       * @private
       */
      _copy(input2, offset_input, output, offset_output, size2) {
        if (!size2) {
          return;
        }
        if (offset_input === 0 && offset_output + input2.length <= this._storage_capacity() && input2.length === size2) {
          output.set(input2, offset_output);
          return;
        }
        let i2 = 0;
        const unrollFactor = 16;
        for (; i2 <= size2 - unrollFactor; i2 += unrollFactor) {
          output[offset_output + i2] = input2[offset_input + i2];
          output[offset_output + i2 + 1] = input2[offset_input + i2 + 1];
          output[offset_output + i2 + 2] = input2[offset_input + i2 + 2];
          output[offset_output + i2 + 3] = input2[offset_input + i2 + 3];
          output[offset_output + i2 + 4] = input2[offset_input + i2 + 4];
          output[offset_output + i2 + 5] = input2[offset_input + i2 + 5];
          output[offset_output + i2 + 6] = input2[offset_input + i2 + 6];
          output[offset_output + i2 + 7] = input2[offset_input + i2 + 7];
          output[offset_output + i2 + 8] = input2[offset_input + i2 + 8];
          output[offset_output + i2 + 9] = input2[offset_input + i2 + 9];
          output[offset_output + i2 + 10] = input2[offset_input + i2 + 10];
          output[offset_output + i2 + 11] = input2[offset_input + i2 + 11];
          output[offset_output + i2 + 12] = input2[offset_input + i2 + 12];
          output[offset_output + i2 + 13] = input2[offset_input + i2 + 13];
          output[offset_output + i2 + 14] = input2[offset_input + i2 + 14];
          output[offset_output + i2 + 15] = input2[offset_input + i2 + 15];
        }
        for (; i2 < size2; i2++) {
          output[offset_output + i2] = input2[offset_input + i2];
        }
      }
    };
  }
});

// src/transport/pipe.ts
function timeBin(us) {
  if (us <= 2048) return Math.max(0, Math.ceil(us / 16) - 1);
  if (us <= 10240) return 127 + Math.ceil((us - 2048) / 128);
  return Math.min(BINS - 1, 191 + Math.ceil((us - 10240) / 1024));
}
function upperMicros(bin) {
  if (bin < 128) return (bin + 1) * 16;
  if (bin < 192) return 2048 + (bin - 127) * 128;
  return 10240 + (bin - 191) * 1024;
}
function allocatePipe(frames) {
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > 65536) throw new RangeError("Invalid audio ring size");
  const control = new SharedArrayBuffer(HEADER_BYTES + 2 * BINS * 4);
  new Int32Array(control)[CTRL.offsetHi] = -1;
  new Int32Array(control)[CTRL.lowWater] = frames;
  return { audio: RingBuffer.getStorageForCapacity(frames * 2, Float32Array), control };
}
var CHUNK, CTRL, BINS, HEADER_BYTES, AudioPipe;
var init_pipe = __esm({
  "src/transport/pipe.ts"() {
    "use strict";
    init_dist();
    CHUNK = 128;
    CTRL = { active: 0, wake: 1, underruns: 2, missingFrames: 3, queue: 4, late: 5, rejected: 6, playSeq: 7, playLo: 8, playHi: 9, offsetLo: 14, offsetHi: 15, lowWater: 16 };
    BINS = 256;
    HEADER_BYTES = 68;
    AudioPipe = class {
      control;
      produced;
      ring;
      hist;
      maxMicros;
      lowWater = Infinity;
      lastPlayback = 0;
      lastContextOffset;
      scratch = new Float32Array(CHUNK * 2);
      constructor(storage) {
        this.ring = new RingBuffer(storage.audio, Float32Array);
        this.control = new Int32Array(storage.control, 0, 17);
        this.produced = new BigInt64Array(storage.control, 48, 1);
        this.maxMicros = new Int32Array(storage.control, 40, 2);
        this.hist = new Int32Array(storage.control, HEADER_BYTES, 2 * BINS);
      }
      get availableFrames() {
        return this.ring.availableRead() / 2;
      }
      get writableFrames() {
        return this.ring.availableWrite() / 2;
      }
      write(left, right, count) {
        if (!Number.isSafeInteger(count) || count < 0 || count > left.length || count > right.length || count > this.writableFrames) throw new RangeError("Invalid audio ring write");
        let offset = 0;
        while (offset < count) {
          const n = Math.min(count - offset, CHUNK);
          for (let i2 = 0; i2 < n; i2++) {
            this.scratch[2 * i2] = left[offset + i2];
            this.scratch[2 * i2 + 1] = right[offset + i2];
          }
          if (this.ring.push(this.scratch, n * 2) !== n * 2) throw new Error("Concurrent audio producer");
          offset += n;
        }
      }
      /** Audio thread: no waits, temporary views, allocations or fixed-quantum assumption. */
      read(left, right) {
        const queued = this.availableFrames;
        const available = Math.min(queued, left.length, right.length);
        const remaining = queued - available;
        if (remaining < this.lowWater) {
          this.lowWater = remaining;
          Atomics.store(this.control, CTRL.lowWater, remaining);
        }
        let offset = 0;
        while (offset < available) {
          const n = Math.min(available - offset, CHUNK);
          this.ring.pop(this.scratch, 2 * n);
          for (let i2 = 0; i2 < n; i2++) {
            left[offset + i2] = this.scratch[2 * i2];
            right[offset + i2] = this.scratch[2 * i2 + 1];
          }
          offset += n;
        }
        if (offset < left.length) left.fill(0, offset);
        if (offset < right.length) right.fill(0, offset);
        return offset;
      }
      publishPlayback(frames, contextOffset) {
        Atomics.add(this.control, CTRL.playSeq, 1);
        Atomics.store(this.control, CTRL.playLo, frames >>> 0);
        Atomics.store(this.control, CTRL.playHi, Math.floor(frames / 4294967296));
        Atomics.store(this.control, CTRL.offsetLo, contextOffset >>> 0);
        Atomics.store(this.control, CTRL.offsetHi, Math.floor(contextOffset / 4294967296));
        Atomics.add(this.control, CTRL.playSeq, 1);
      }
      readPlayback() {
        for (let attempt = 0; attempt < 4; attempt++) {
          const sequence2 = Atomics.load(this.control, CTRL.playSeq);
          const hi = Atomics.load(this.control, CTRL.playHi), lo = Atomics.load(this.control, CTRL.playLo) >>> 0;
          const offsetHi = Atomics.load(this.control, CTRL.offsetHi), offsetLo = Atomics.load(this.control, CTRL.offsetLo) >>> 0;
          if ((sequence2 & 1) === 0 && Atomics.load(this.control, CTRL.playSeq) === sequence2) {
            this.lastPlayback = hi * 4294967296 + lo;
            this.lastContextOffset = offsetHi < 0 ? void 0 : offsetHi * 4294967296 + offsetLo;
            return;
          }
        }
      }
      get outputFrames() {
        this.readPlayback();
        return this.lastPlayback;
      }
      get contextFrameOffset() {
        this.readPlayback();
        return this.lastContextOffset;
      }
      /** One writer per histogram. Fine bins below 2 ms, then 128 us and 1024 us bins; overflow uses the observed maximum. */
      recordMicros(side, microseconds) {
        const group = side === "producer" ? 0 : 1;
        const duration = Math.max(0, Math.ceil(microseconds));
        const bin = timeBin(duration);
        if (duration > Atomics.load(this.maxMicros, group)) Atomics.store(this.maxMicros, group, duration);
        Atomics.add(this.hist, group * BINS + bin, 1);
      }
      timing(side) {
        const group = side === "producer" ? 0 : 1, offset = group * BINS;
        let samples = 0;
        for (let i2 = 0; i2 < BINS; i2++) samples += Atomics.load(this.hist, offset + i2) >>> 0;
        const maxUs = Atomics.load(this.maxMicros, group) >>> 0;
        let accumulated = 0, p99UpperUs = 0;
        for (let i2 = 0; samples > 0 && i2 < BINS; i2++) {
          accumulated += Atomics.load(this.hist, offset + i2) >>> 0;
          if (accumulated >= Math.ceil(samples * 0.99)) {
            p99UpperUs = i2 === BINS - 1 ? maxUs : Math.min(maxUs, upperMicros(i2));
            break;
          }
        }
        return { samples, p99UpperUs, maxUs };
      }
      wake() {
        Atomics.add(this.control, CTRL.wake, 1);
        Atomics.notify(this.control, CTRL.wake, 1);
      }
    };
  }
});

// src/transport/events.ts
function secondsToFrames(events, sampleRate, contextOffset = 0) {
  return events.map(({ time, bytes }) => {
    const absolute = Math.round(time * sampleRate);
    if (!Number.isFinite(time) || time < 0 || !Number.isSafeInteger(absolute)) throw new RangeError("Invalid event time");
    return { frame: Math.max(0, absolute - contextOffset), bytes };
  });
}
function checkPacket(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new RangeError("Expected a complete MIDI packet");
  const status = bytes[0];
  if (status === 240) {
    if (bytes.length < 2 || bytes[bytes.length - 1] !== 247) throw new RangeError("Unterminated SysEx");
  } else if (status < 128 || status >= 240 || bytes.length !== channelLength(status)) {
    throw new RangeError("Expected a complete channel-voice message or SysEx");
  }
  const end = bytes.length - (status === 240 ? 1 : 0);
  for (let i2 = 1; i2 < end; i2++) if (bytes[i2] >= 128) throw new RangeError("Status byte inside MIDI data");
}
var before, channelLength, FrameQueue, MidiStream;
var init_events = __esm({
  "src/transport/events.ts"() {
    "use strict";
    before = (a, b) => a.frame < b.frame || a.frame === b.frame && a.order < b.order;
    channelLength = (status) => (status & 224) === 192 ? 2 : 3;
    FrameQueue = class {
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
    MidiStream = class {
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
  }
});

// src/transport/session.ts
function assetURL(value) {
  const base2 = new URL(value?.href ?? "./", import.meta.url);
  if (!base2.pathname.endsWith("/")) base2.pathname += "/";
  return base2;
}
function validatePreroll(frames, rate) {
  if (!Number.isSafeInteger(frames) || frames < 0 || frames > rate * 30) throw new RangeError("prerollFrames must be between zero and thirty seconds at the output sample rate");
  return frames;
}
var Session;
var init_session = __esm({
  "src/transport/session.ts"() {
    "use strict";
    init_events();
    Session = class {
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
  }
});

// src/transport/live.ts
function installWorklet(context, url) {
  let cache = installed.get(context);
  if (!cache) {
    cache = /* @__PURE__ */ new Map();
    installed.set(context, cache);
  }
  let task = cache.get(url.href);
  if (!task) {
    task = context.audioWorklet.addModule(url.href).catch((error) => {
      cache.delete(url.href);
      throw error;
    });
    cache.set(url.href, task);
  }
  return task;
}
var installed, VaSynth;
var init_live = __esm({
  "src/transport/live.ts"() {
    "use strict";
    init_pipe();
    init_session();
    init_events();
    installed = /* @__PURE__ */ new WeakMap();
    VaSynth = class _VaSynth {
      constructor(ctx, base2, storage) {
        this.ctx = ctx;
        this.pipe = new AudioPipe(storage);
        this.output = new AudioWorkletNode(ctx, "defuss-va-output-v1", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: storage
        });
        try {
          this.worker = new Worker(new URL("worker.js", base2), { type: "module", name: "defuss-va-render" });
        } catch (error) {
          Atomics.store(this.pipe.control, CTRL.active, -1);
          this.output.disconnect();
          this.output.port.close();
          throw error;
        }
        this.worker.onmessage = ({ data }) => {
          if (data.type === "fatal") this.fail(new Error(data.error));
          else if (data.type === "stats") this.telemetry = data.values;
          else {
            const entry = this.requests.get(data.id);
            if (!entry) return;
            this.requests.delete(data.id);
            if (data.error) entry.reject(new Error(data.error));
            else entry.resolve();
          }
        };
        this.worker.onerror = (event) => this.fail(new Error(event.message || "Render worker failed"));
        this.worker.onmessageerror = () => this.fail(new Error("Invalid render-worker message"));
        this.output.onprocessorerror = () => this.fail(new Error("AudioWorklet failed"));
      }
      ctx;
      output;
      pipe;
      worker;
      nextId = 0;
      requests = /* @__PURE__ */ new Map();
      telemetry = {};
      error;
      closing;
      finished = false;
      static async open(options) {
        if (globalThis.crossOriginIsolated !== true || typeof SharedArrayBuffer === "undefined") throw new Error("Shared audio requires a cross-origin-isolated page (COOP: same-origin and COEP: require-corp)");
        if (options.context.state === "closed") throw new Error("AudioContext is closed");
        if (options.signal?.aborted) throw new DOMException("Synth loading cancelled", "AbortError");
        const rate = options.context.sampleRate;
        const preroll = validatePreroll(options.prerollFrames ?? (options.model === "jp8000" ? 2 * rate : 0), rate);
        const latency = options.latencyFrames ?? 512;
        if (!Number.isSafeInteger(latency) || latency < 128 || latency > 65536) throw new RangeError("latencyFrames must be 128 through 65536");
        const timeout = options.bootTimeoutMs ?? 18e4;
        if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 2147483647) throw new RangeError("Invalid bootTimeoutMs");
        const base2 = assetURL(options.assetBase);
        let synth;
        let rejectStartup;
        const stopped = new Promise((_, reject) => {
          rejectStartup = reject;
        });
        const stop = (error) => {
          synth?.fail(error);
          rejectStartup(error);
        };
        const abort = () => stop(new DOMException("Synth loading cancelled", "AbortError"));
        options.signal?.addEventListener("abort", abort, { once: true });
        const timer = setTimeout(() => stop(new Error("Firmware boot timed out")), timeout);
        try {
          const firmware2 = Uint8Array.from(options.firmware);
          await Promise.race([installWorklet(options.context, new URL("worklet.js", base2)), stopped]);
          const storage = allocatePipe(latency);
          synth = new _VaSynth(options.context, base2, storage);
          await Promise.race([synth.post({ op: "init", model: options.model, firmware: firmware2, rate, base: base2.href, mode: options.mode, pipe: storage, initialEvents: options.initialEvents, preroll }, [firmware2.buffer]), stopped]);
          return synth;
        } catch (error) {
          synth?.fail(error instanceof Error ? error : new Error(String(error)));
          throw error;
        } finally {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", abort);
        }
      }
      post(command, transfer = []) {
        if (this.finished || this.closing && command.op !== "close") return Promise.reject(this.error ?? new Error("Synth is closed"));
        const id = ++this.nextId;
        return new Promise((resolve, reject) => {
          this.requests.set(id, { resolve, reject });
          try {
            this.worker.postMessage({ ...command, id }, transfer);
          } catch (error) {
            this.requests.delete(id);
            reject(error);
          }
        });
      }
      fail(reason, failure = true) {
        if (this.finished) return;
        if (failure) this.error = reason;
        this.finished = true;
        Atomics.store(this.pipe.control, CTRL.active, -1);
        this.pipe.wake();
        this.worker.terminate();
        this.output.disconnect();
        this.output.port.close();
        for (const { reject } of this.requests.values()) reject(reason);
        this.requests.clear();
      }
      schedule(events) {
        return this.post({ op: "schedule", events });
      }
      /**
       * Absolute AudioContext seconds. Snapshot the clock at submission; a later underrun delays
       * already queued notes. Before the first active quantum the current context time is the epoch.
       * Already rendered targets deliver on the first unrendered frame and count as late.
       */
      async scheduleTimed(events) {
        const offset = this.pipe.contextFrameOffset ?? Math.round(this.ctx.currentTime * this.ctx.sampleRate);
        return this.schedule(secondsToFrames(events, this.ctx.sampleRate, offset));
      }
      send(bytes) {
        return this.post({ op: "send", bytes });
      }
      clear() {
        return this.post({ op: "clear" });
      }
      get failure() {
        return this.error;
      }
      stats() {
        const control = this.pipe.control;
        const producer = this.pipe.timing("producer"), worklet = this.pipe.timing("worklet");
        return {
          ...this.telemetry,
          producerBlocks: producer.samples,
          producerP99UpperUs: producer.p99UpperUs,
          producerMaxUs: producer.maxUs,
          timedWorkletQuanta: worklet.samples,
          workletP99UpperUs: worklet.p99UpperUs,
          workletMaxUs: worklet.maxUs,
          frame: Number(Atomics.load(this.pipe.produced, 0)),
          bufferedFrames: this.pipe.availableFrames,
          lowWaterFrames: Atomics.load(control, CTRL.lowWater),
          contextFrameOffset: this.pipe.contextFrameOffset ?? Math.round(this.ctx.currentTime * this.ctx.sampleRate),
          queuedEvents: Atomics.load(control, CTRL.queue),
          lateEvents: Atomics.load(control, CTRL.late) >>> 0,
          droppedBatches: Atomics.load(control, CTRL.rejected) >>> 0,
          underruns: Atomics.load(control, CTRL.underruns) >>> 0,
          underrunFrames: Atomics.load(control, CTRL.missingFrames) >>> 0,
          outputFrames: this.pipe.outputFrames
        };
      }
      close() {
        if (this.closing) return this.closing;
        if (this.finished) return Promise.resolve();
        this.output.disconnect();
        this.closing = new Promise((resolve) => {
          const finish = () => {
            this.fail(new Error("Synth closed"), false);
            resolve();
          };
          const timer = setTimeout(finish, 250);
          void this.post({ op: "close" }).catch(() => {
          }).finally(() => {
            clearTimeout(timer);
            finish();
          });
        });
        return this.closing;
      }
    };
  }
});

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
function build(shared, bodies) {
  const code = new Bytes(bodies.reduce((n, body) => n + body.out.length + 16, 16));
  code.unsigned(bodies.length);
  for (const body of bodies) {
    const head = new Bytes();
    head.byte(1);
    head.unsigned(body.locals);
    head.byte(127);
    code.unsigned(head.length + body.out.length + 1);
    code.append(head.view());
    code.append(body.out.view());
    code.byte(11);
  }
  const out = new Bytes(code.length + 128);
  const section = (id, content) => {
    out.byte(id);
    out.unsigned(content.length);
    out.append(content);
  };
  out.append([0, 97, 115, 109, 1, 0, 0, 0]);
  section(1, [2, 96, 3, 127, 127, 127, 0, 96, 0, 0]);
  section(2, [2, 1, 101, 1, 109, 2, ...shared ? [3, 0, ...unsigned(65536)] : [0, 0], 1, 101, 1, 116, 0, 0]);
  section(3, [...unsigned(bodies.length), ...bodies.map(() => 1)]);
  section(7, [1, 3, 114, 117, 110, 0, ...unsigned(bodies.length)]);
  section(10, code.view());
  return out.data.slice(0, out.length);
}
function dispatch(functions) {
  const count = functions.length;
  let module = dispatchModules.get(count);
  if (!module) {
    const imports2 = [count];
    const body = [0];
    for (let i2 = 0; i2 < count; i2++) {
      imports2.push(1, 101, 1, 65 + i2, 0, 0);
      body.push(16, i2);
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
  functions.forEach((f, i2) => {
    imports[String.fromCharCode(65 + i2)] = f;
  });
  return new WebAssembly.Instance(module, { e: imports }).exports.run;
}
var Bytes, Body, dispatchModules;
var init_wasm = __esm({
  "src/jit/wasm.ts"() {
    "use strict";
    Bytes = class {
      data;
      length = 0;
      constructor(capacity = 1024) {
        this.data = new Uint8Array(capacity);
      }
      reserve(n) {
        if (this.length + n <= this.data.length) return;
        const grown = new Uint8Array(Math.max(2 * this.data.length, this.length + n));
        grown.set(this.data.subarray(0, this.length));
        this.data = grown;
      }
      byte(b) {
        this.reserve(1);
        this.data[this.length++] = b;
      }
      unsigned(value) {
        this.reserve(5);
        value >>>= 0;
        while (value >= 128) {
          this.data[this.length++] = value & 127 | 128;
          value >>>= 7;
        }
        this.data[this.length++] = value;
      }
      signed(value) {
        this.reserve(5);
        value |= 0;
        for (; ; ) {
          const part = value & 127;
          value >>= 7;
          if (value === 0 && !(part & 64) || value === -1 && part & 64) {
            this.data[this.length++] = part;
            return;
          }
          this.data[this.length++] = part | 128;
        }
      }
      append(bytes) {
        this.reserve(bytes.length);
        this.data.set(bytes, this.length);
        this.length += bytes.length;
      }
      view() {
        return this.data.subarray(0, this.length);
      }
    };
    Body = class {
      // A 384-cycle ESP frame body is about 50 KB.
      out = new Bytes(1 << 16);
      locals = 0;
      local() {
        return this.locals++;
      }
      constant(value) {
        this.out.byte(65);
        this.out.signed(value);
      }
      get(local) {
        this.out.byte(32);
        this.out.unsigned(local);
      }
      set(local) {
        this.out.byte(33);
        this.out.unsigned(local);
      }
      tee(local) {
        this.out.byte(34);
        this.out.unsigned(local);
      }
      op(...ops) {
        for (const op of ops) this.out.byte(op);
      }
      memory(op, offset = 0, alignment = 2) {
        this.out.byte(op);
        this.out.byte(alignment);
        this.out.unsigned(offset);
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
      sign(bits2) {
        this.constant(32 - bits2);
        this.op(116);
        this.constant(32 - bits2);
        this.op(117);
      }
      /** Direct call to function `index` of the same module. */
      call(index) {
        this.out.byte(16);
        this.out.unsigned(index);
      }
    };
    dispatchModules = /* @__PURE__ */ new Map();
  }
});

// src/jit/esp.ts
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
  const u82 = new Uint8Array(memory.buffer), view = new DataView(memory.buffer);
  return { activeNext: u82[at.activeN] !== 0, start: view.getUint16(at.start, true), activeCurrent: u82[at.activeC] !== 0, commit: view.getUint16(at.commit, true) };
}
function compile(memory, desc, tick, start, end, entry, live2) {
  const shared = desc.subarray(24);
  const words = [desc.subarray(0, 12), desc.subarray(12, 24)].map((core) => new Uint32Array(memory.buffer, core[7], CYCLES));
  for (const program of words) {
    for (const word of program.subarray(start, end)) {
      const op = word >>> 16 & 124, mem = word >>> 10 & 255;
      if (op === 52 && mem >= 192 && (mem & 15) < 4) return null;
    }
  }
  const lastAUsed = words.map((program) => {
    const used = Array.from({ length: end }, () => true);
    let next = true;
    for (let pc = end - 1; pc >= start; pc--) {
      used[pc] = next;
      const w = program[pc];
      if (w) next = (w >>> 16 & 124) === 52 && (w >>> 10 & 255) >= 192 && (w >>> 10 & 15) === 6;
    }
    return used;
  });
  const segment = (eram, finish) => {
    const emit = new Body();
    const cores = [
      new Core(emit, desc.subarray(0, 12), shared, memory, desc[35], live2?.subarray(0, CYCLES)),
      new Core(emit, desc.subarray(12, 24), shared, memory, desc[36], live2?.subarray(CYCLES))
    ];
    for (let pc = start; pc < end; pc++) {
      eram(emit, cores[1].words[pc] >>> 23 & 31, pc);
      cores[1].step(pc, lastAUsed[1][pc]);
      cores[0].step(pc, lastAUsed[0][pc]);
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
function predictEram(program, live2) {
  const state2 = { ...live2 }, entries = [];
  for (let frame = 0; frame < 2; frame++) {
    for (let pc = 0; pc < CYCLES; pc++) {
      if (frame && pc % SEGMENT === 0) entries.push({ ...state2 });
      eramCycle(state2, program[pc] >>> 23 & 31, pc);
    }
  }
  return entries;
}
function structuralWord(w) {
  if (w === 0 || (w >>> 16 & 124) === 48) return w;
  return (w & ~255 | 2147483648) >>> 0;
}
function signatureWord(w, live2) {
  return live2 ? structuralWord(w) : w;
}
function createEspJit(timing = "cycle") {
  const desktop = timing === "desktop";
  let compiled = 0, unsupported = 0, generatedBytes = 0, compileMs = 0, cacheHits = 0;
  let retiredCompiledFrames = 0, retiredInterpretedFrames = 0;
  const live2 = /* @__PURE__ */ new Map();
  function read(memory, address2) {
    return new Uint32Array(memory.buffer, address2, 2);
  }
  return {
    options: {
      defussEspDesktop: desktop,
      defussEspCompile(memory, address2, tick) {
        const desc = new Uint32Array(memory.buffer, address2, 50);
        let chips = live2.get(memory);
        if (!chips) {
          chips = /* @__PURE__ */ new Map();
          live2.set(memory, chips);
        }
        const key = desc[32], previous = chips.get(key);
        const first = new Uint32Array(memory.buffer, desc[7], CYCLES);
        const second = new Uint32Array(memory.buffer, desc[19], CYCLES);
        const edits = new Uint8Array(memory.buffer, desc[48], 2 * CYCLES), liveFlags = new Uint8Array(2 * CYCLES);
        for (let i2 = 0; i2 < 2 * CYCLES; i2++) liveFlags[i2] = desktop || edits[i2] ? 1 : 0;
        const signature = new Uint32Array(4 * CYCLES);
        for (let i2 = 0; i2 < CYCLES; i2++) {
          signature[i2] = signatureWord(first[i2], liveFlags[i2]);
          signature[CYCLES + i2] = signatureWord(second[i2], liveFlags[CYCLES + i2]);
          signature[2 * CYCLES + i2] = liveFlags[i2];
          signature[3 * CYCLES + i2] = liveFlags[CYCLES + i2];
        }
        const publish = (run2) => {
          new Uint8Array(memory.buffer, desc[49], 2 * CYCLES).set(run2 ? liveFlags : liveFlags.fill(1));
          return run2;
        };
        if (previous && signature.every((v, i2) => v === previous.signature[i2])) {
          cacheHits++;
          return publish(previous.run);
        }
        const start = performance.now(), segments = [];
        const entries = desc[31] ? predictEram(second, readEramControl(memory, eramAddresses(desc))) : [];
        for (let offset = 0; offset < CYCLES; offset += SEGMENT) {
          const entry = entries[offset / SEGMENT];
          const words = new Uint32Array(4 * SEGMENT + 4);
          for (let q = 0; q < 4; q++) words.set(signature.subarray(q * CYCLES + offset, q * CYCLES + offset + SEGMENT), q * SEGMENT);
          if (entry) words.set([+entry.activeNext, entry.activeNext ? entry.start : 0, +entry.activeCurrent, entry.activeCurrent ? entry.commit : 0], 4 * SEGMENT);
          const old = previous?.segments[offset / SEGMENT];
          if (old && words.every((word, i2) => word === old.signature[i2])) {
            segments.push(old);
            continue;
          }
          const result = compile(memory, desc, tick, offset, offset + SEGMENT, entry, desktop ? void 0 : liveFlags);
          if (result) {
            compiled++;
            generatedBytes += result.bytes;
          }
          segments.push({ signature: words, run: result?.run ?? null });
        }
        const run = segments.some((s) => !s.run) ? null : segments.length === 1 ? segments[0].run : dispatch(segments.map((s) => s.run));
        if (!run) {
          unsupported++;
          if (desktop) throw new Error("Desktop ESP execution does not support a program with delayed jumps");
        }
        chips.set(key, { signature, run, segments });
        compileMs += performance.now() - start;
        return publish(run);
      },
      defussEspRelease(memory, address2) {
        const chips = live2.get(memory);
        if (!chips || !chips.delete(address2)) return;
        if (!chips.size) live2.delete(memory);
        const counts = read(memory, address2);
        retiredCompiledFrames += counts[0];
        retiredInterpretedFrames += counts[1];
      }
    },
    get stats() {
      let compiledFrames = retiredCompiledFrames, interpretedFrames = retiredInterpretedFrames;
      for (const [memory, chips] of live2) for (const address2 of chips.keys()) {
        const counters = read(memory, address2);
        compiledFrames += counters[0];
        interpretedFrames += counters[1];
      }
      return { compiled, unsupported, generatedBytes, compileMs, cacheHits, compiledFrames, interpretedFrames };
    }
  };
}
var LT, GE, SELECT, ADD, SUB, MUL, AND, OR, XOR, SHL, SHR, CYCLES, REPLACES_IRAM_INPUT, Core, EQ, NE, LE_U, SHR_U, IF, ELSE, END, VOID, StaticEram, SEGMENT;
var init_esp = __esm({
  "src/jit/esp.ts"() {
    "use strict";
    init_wasm();
    LT = 72;
    GE = 78;
    SELECT = 27;
    ADD = 106;
    SUB = 107;
    MUL = 108;
    AND = 113;
    OR = 114;
    XOR = 115;
    SHL = 116;
    SHR = 117;
    CYCLES = 384;
    REPLACES_IRAM_INPUT = /* @__PURE__ */ new Set([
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
    Core = class {
      constructor(emit, core, shared, memory, parameters = 0, live2) {
        this.emit = emit;
        this.core = core;
        this.shared = shared;
        this.parameters = parameters;
        this.live = live2;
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
        this.accumulators = [8, 10].map((i2) => {
          const pool = [e.local(), e.local(), e.local(), e.local()];
          e.assign(pool[0], core[i2]);
          for (let j = 0; j < 3; j++) e.assign(pool[j + 1], core[i2 + 1] + 4 * j);
          return { current: pool[0], history: pool.slice(1), pool, accAt: core[i2], histAt: core[i2 + 1] };
        });
      }
      emit;
      core;
      shared;
      parameters;
      live;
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
      /** Push clamp(se30(local), 24 bits): accumulator locals hold values reduced mod 2^30 only where observed. */
      sat(local) {
        const e = this.emit;
        e.get(local);
        e.sign(30);
        e.set(this.a);
        e.constant(-8388608);
        e.get(this.a);
        e.get(this.a);
        e.constant(-8388608);
        e.op(LT, SELECT);
        e.set(this.a);
        e.constant(8388607);
        e.get(this.a);
        e.get(this.a);
        e.constant(8388607);
        e.op(GE, SELECT);
      }
      storeIndexed(base2, mem) {
        this.indexed(mem);
        this.emit.get(this.a);
        this.emit.memory(54, base2);
      }
      // IRAM entries this segment has stored or loaded, by mem, and the local holding each value. Only this core's
      // own steps write its IRAM while the segment runs (the ERAM call reaches ERAM state only), so a later read of
      // the same entry reuses the local instead of loading again.
      iramValues = /* @__PURE__ */ new Map();
      /** Push IRAM entry mem. */
      readIram(mem) {
        const e = this.emit, known = this.iramValues.get(mem);
        if (known !== void 0) {
          e.get(known);
          return;
        }
        const v = e.local();
        this.indexed(mem);
        e.memory(40, this.core[0]);
        e.tee(v);
        this.iramValues.set(mem, v);
      }
      /** Store this.a to IRAM entry mem. */
      storeIram(mem) {
        const e = this.emit, v = e.local();
        this.storeIndexed(this.core[0], mem);
        e.get(this.a);
        e.set(v);
        this.iramValues.set(mem, v);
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
      step(pc, lastAUsed = true) {
        const e = this.emit, w = this.words[pc], slot = pc % 3;
        if (w) {
          const op = w >>> 16 & 124, mem = w >>> 10 & 255, shifted = w >>> 8 & 3, coef = w & 255;
          const A = this.accumulators[0], B = this.accumulators[1];
          let dest = 0, clear = false, shift = [7, 6, 5, 3][shifted];
          const known = !!this.live && !this.live[pc], gainValue = coef << 24 >> 24;
          const gain = () => {
            if (known) e.constant(gainValue);
            else e.load(this.parameters ? this.parameters + 2 * pc : this.core[7] + 4 * pc, 44, 0);
          };
          const doublePrecision = op === 52 && mem >= 192 && (mem & 15) === 6;
          const zeroProduct = known && gainValue === 0 && op !== 48 && !doublePrecision;
          const inputUnused = zeroProduct && !lastAUsed && (op < 8 || op === 16 || op === 20 || op === 32 || op === 36 || op >= 96 && op < 128 && !(op & 8));
          const readsRam = !REPLACES_IRAM_INPUT.has(op) && !(op === 48 && coef & 4) && !(op === 52 && (mem >= 160 && mem < 176 || mem >= 192 && ((mem & 15) === 6 || (mem & 15) >= 10)));
          if (readsRam && !inputUnused) {
            if (mem >= 1 && mem <= 4) e.constant([0, 16, 1024, 65536, 4194304][mem]);
            else this.readIram(mem);
            e.set(this.a);
          }
          const pipe = (acc2) => acc2.history[slot];
          const saturated = (acc2) => {
            this.sat(pipe(acc2));
            e.set(this.a);
          };
          const iram = () => this.storeIram(mem);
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
              if (!inputUnused) {
                this.indexed(mem);
                e.memory(40, this.shared[0]);
                e.set(this.a);
              }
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
                this.readIram(mem);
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
                    e.constant(0);
                    e.get(pipe(reg));
                    e.sign(30);
                    e.memory(54, this.shared[3]);
                    break;
                  case 10:
                  case 11:
                    e.constant(0);
                    this.sat(pipe(reg));
                    e.memory(54, (mem & 15) === 10 ? this.shared[1] : this.shared[5]);
                    this.readIram(mem);
                    e.set(this.a);
                    break;
                  case 12:
                  case 13:
                  case 14:
                  case 15:
                    e.assign(this.a, this.shared[4]);
                    this.storeIram(mem | 240);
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
              if (!inputUnused) {
                e.get(this.a);
                e.constant(-1);
                e.op(XOR);
                e.constant(8388607);
                e.op(AND);
                e.set(this.a);
              }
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
          if (!inputUnused) {
            if (this.stepsSinceCondition < 10) {
              e.constant(0);
              e.get(this.a);
              e.get(this.skip);
              e.constant(1 << this.stepsSinceCondition);
              e.op(AND, SELECT);
              e.set(this.a);
            }
            e.get(this.a);
            e.set(this.lastA);
          }
          e.constant(op === 48 ? 1 : 0);
          e.set(this.last30);
          const acc = this.accumulators[dest];
          const old = acc.current;
          const next = acc.pool.find((x2) => x2 !== acc.history[(slot + 1) % 3] && x2 !== acc.history[(slot + 2) % 3]);
          if (zeroProduct) {
            if (clear) {
              e.constant(0);
              e.set(next);
              acc.current = next;
            }
          } else {
            if (!clear) e.get(old);
            e.get(this.a);
            const k = Math.log2(gainValue);
            if (known && !customGain && Number.isInteger(k) && !this.parameters) {
              if (k > shift) {
                e.constant(k - shift);
                e.op(SHL);
              } else if (k < shift) {
                e.constant(shift - k);
                e.op(SHR);
              }
            } else {
              if (customGain) e.get(this.b);
              else gain();
              e.op(MUL);
              if (this.parameters) e.load(this.parameters + 2 * pc + 1, 45, 0);
              else e.constant(shift);
              e.op(SHR);
            }
            if (!clear) e.op(ADD);
            e.set(next);
            acc.current = next;
          }
          if (op === 80) {
            this.skipValue();
            e.constant(1);
            e.op(SHR);
            e.constant(960);
            e.constant(48);
            e.get(next);
            e.sign(30);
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
        const store = (address2, local) => {
          e.constant(0);
          e.get(local);
          e.sign(30);
          e.memory(54, address2);
        };
        for (const a of this.accumulators) {
          store(a.accAt, a.current);
          for (let i2 = 0; i2 < 3; i2++) store(a.histAt + 4 * i2, a.history[i2]);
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
    EQ = 70;
    NE = 71;
    LE_U = 77;
    SHR_U = 118;
    IF = 4;
    ELSE = 5;
    END = 11;
    VOID = 64;
    StaticEram = class {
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
    SEGMENT = 384;
  }
});

// src/jit/dsp563.ts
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
function moduleBytes(fn, shared, links = 0, backedge = false) {
  const section = (id, content) => [id, ...unsigned(content.length)].concat(content);
  const memory = shared ? [3, 0, ...unsigned(65536)] : [0, 0];
  const { size: size2, head, body } = fn.encode();
  const bodyLength = body.reduce((n, part) => n + part.length, 0);
  const code = 1 + size2.length + head.length + bodyLength + 1;
  const imports = [...unsigned(1 + links + (backedge ? 1 : 0)), 1, 101, 1, 109, 2, ...memory];
  for (let i2 = 0; i2 < links; i2++) {
    const name = [..."f" + i2].map((c) => c.charCodeAt(0));
    imports.push(1, 101, name.length, ...name, 0, 0);
  }
  if (backedge) imports.push(1, 101, 1, 98, 0, 1);
  const prefix = [0, 97, 115, 109, 1, 0, 0, 0].concat(
    section(1, [2, 96, 2, I32, I32, 1, I32, 96, 3, I32, I32, I32, 1, I32]),
    section(2, imports),
    section(3, [1, 0]),
    section(7, [1, 3, 114, 117, 110, 0, ...unsigned(links + (backedge ? 1 : 0))]),
    [10],
    unsigned(code),
    [1],
    size2,
    head
  );
  const out = new Uint8Array(prefix.length + bodyLength + 1);
  out.set(prefix);
  let at = prefix.length;
  for (const part of body) {
    out.set(part, at);
    at += part.length;
  }
  out[out.length - 1] = END2;
  return out;
}
function aguUpdate(k, i2, add, nLocal, out) {
  const f = k.f, g = k.aguOf(i2);
  const op = add ? I32_ADD : I32_SUB;
  const step = () => nLocal === null ? f.i32(1) : f.get(nLocal);
  if (g.mode === "linear") {
    f.get(k.r[i2]);
    step();
    f.op(op);
    f.i32(16777215);
    f.op(I32_AND);
    f.set(out);
    return;
  }
  if (g.mode === "wrap") {
    const temp = k.tmp32();
    f.get(k.r[i2]);
    f.i32(g.mask);
    f.op(I32_AND);
    f.set(temp);
    f.get(k.r[i2]);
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
  f.get(k.r[i2]);
  f.get(g.lmask);
  f.i32(-1);
  f.op(I32_XOR);
  f.op(I32_AND);
  f.set(lower);
  f.get(k.r[i2]);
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
  if (d.sizeXY === d.sizeP) {
    f.get(ea);
    f.i32(d.sizeP);
    f.op(I32_LT_U);
    return;
  }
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
  const at = k.tmp32(), v = k.tmp32();
  address(k, ea, area);
  f.set(at);
  f.get(value);
  f.i32(16777215);
  f.op(I32_AND);
  f.set(v);
  f.get(at);
  f.mem(LOAD32, 0);
  f.get(v);
  f.op(I32_NE);
  f.get(k.wrote);
  f.op(I32_OR);
  f.set(k.wrote);
  k.wroteAny = true;
  f.get(at);
  f.get(v);
  f.mem(STORE32, 0);
  if (k.d.bridged <= k.start + k.words) {
    k.writesMemory = true;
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
    case 5:
      return addSubCmp(k, code, d, () => jjj(k, byte >> 4 & 7, d));
    // ADD, SUB, CMP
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
function addSubCmp(k, code, d, operand) {
  const f = k.f, acc = d ? k.b : k.a, res = k.tmp64(), out = k.tmp64();
  f.get(acc);
  operand();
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
function immediateAlu(k, kind, op, ext) {
  const code = kind < 24 ? 2 : kind < 26 ? 3 : 5, long = kind & 1, d = op >> 3 & 1;
  if (long && ext === void 0) return false;
  const iiiiii = BigInt(op >> 8 & 63);
  const value = long ? BigInt.asUintN(56, BigInt(ext << 8 >> 8) << 24n) : iiiiii << 24n;
  const r = addSubCmp(k, code, d, () => k.f.i64(value));
  if (r) {
    k.f.get(r.value);
    k.f.set(r.d ? k.b : k.a);
    k.writes[r.d ? "b" : "a"] = true;
  }
  return true;
}
function displacementMove(k, kind, op, ext, exit, selfModified) {
  const f = k.f, long = kind >= 20, area = kind & 1 ? "y" : "x", rrr = op >> 8 & 7;
  const disp = long ? ext === void 0 ? NaN : ext << 8 >> 8 : ((op >> 11 & 63) << 1 | op >> 6 & 1) << 25 >> 25;
  const toMemory = long ? !(op >> 6 & 1) : !(op >> 4 & 1), id = long ? op & 63 : op & 15;
  if (Number.isNaN(disp) || id < 4 || id >= 32 || !k.aguOf(rrr)) return false;
  const step = k.tmp32(), ea = k.tmp32(), v = k.tmp32();
  f.i32(Math.abs(disp));
  f.set(step);
  aguUpdate(k, rrr, disp > 0, step, ea);
  inMemory(k, ea);
  f.op(I32_EQZ, IF2, VOID2);
  exit();
  f.op(END2);
  if (toMemory) {
    if (!readReg(k, id, v)) return false;
    writeMem(k, ea, area, v, selfModified);
  } else {
    readMem(k, ea, area, v);
    if (!writeReg(k, id, v)) return false;
  }
  return true;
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
        if (offset < 0 && k.backedgeHook < 0) return false;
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
    flushCcr(k);
    const v = k.tmp64();
    f.i64(BigInt(next & 16777215) << 24n);
    f.get(k.sr);
    f.op(I64_EXTEND_U);
    f.op(I64_OR);
    f.set(v);
    f.get(slot);
    f.mem(LOAD64, 0);
    f.get(v);
    f.op(I64_NE);
    f.get(k.wrote);
    f.op(I32_OR);
    f.set(k.wrote);
    k.wroteAny = true;
    f.get(slot);
    f.get(v);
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
function scan(view, d, pc, classify, maxWords, volatile, first) {
  const list = [];
  const end = maxWords ? pc + maxWords : d.sizeP;
  const word = (at) => first && at === pc ? first.op : first && at === pc + 1 && first.ext !== void 0 ? first.ext : view.getUint32(d.memP + 4 * at, true);
  for (let at = pc; at + 2 < d.sizeP && list.length < 48; ) {
    if (at !== pc && volatile.has(at)) break;
    const op = word(at);
    const kind = classify(op);
    if (kind === 65535) break;
    const jump = kind >> 16 ? kind & 255 : 0, move = jump ? 0 : kind >> 8, alu = jump ? 0 : kind & 255;
    const mmm6 = (op >> 11 & 7) === 6;
    const long = jump ? EXTENDED.has(jump) || [3, 4, 13].includes(jump) && mmm6 : [2, 3, 4, 5, 8].includes(move) && mmm6;
    const words = long ? 2 : 1;
    if (at + words > end) break;
    list.push({ op, ext: long ? word(at + 1) : void 0, words, move, alu, jump });
    at += words;
    if (isJump(jump) || at === end) break;
  }
  return list;
}
function readDesc(view, at) {
  const w = (i2) => view.getUint32(at + 4 * i2, true);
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
    lf: w(26),
    stale: w(28),
    wrote: w(29),
    dsp: w(30)
  };
}
function staticTarget(i2, at) {
  const { jump, op, ext } = i2;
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
function discover(view, d, entry, classify, loop, covered, links, volatile) {
  const blocks = /* @__PURE__ */ new Map(), work = [entry];
  while (work.length && blocks.size < 24) {
    const s = work.shift();
    if (s !== entry && covered.has(s)) {
      links.add(s);
      continue;
    }
    if (s < 0 || s + 2 >= d.sizeP) continue;
    (volatile.get(s) ?? [void 0]).forEach((variant, k) => {
      const key = variant ? `${s}/${k}` : `${s}`;
      if (blocks.has(key)) return;
      const list = scan(view, d, s, classify, loop && loop.la1 > s ? loop.la1 - s : 0, volatile, variant);
      if (!list.length) return;
      const words = list.reduce((n, i2) => n + i2.words, 0), next = s + words, last = list[list.length - 1];
      blocks.set(key, { start: s, list, words, next, variant });
      const jump = isJump(last.jump) ? last.jump : 0;
      if (!jump) {
        work.push(loop && next === loop.la1 ? loop.start : next);
        return;
      }
      const target = staticTarget(last, next - last.words);
      if (target !== null) work.push(target);
      if ([1, 3, 5, 7, 12, 13, 14].includes(jump)) work.push(next);
    });
  }
  return [...blocks.values()];
}
function lowerInstruction(k, i2, exitBefore, selfModified) {
  const f = k.f, { op, ext, move, alu } = i2;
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
function lowerRegion(view, d, blocks, links, id, backedge) {
  const lo = Math.min(...blocks.map((b) => b.start)), hi = Math.max(...blocks.map((b) => b.next));
  const k = new Block(d, view, lo, hi - lo), f = k.f, n = blocks.length, BUDGET = 0;
  if (backedge) k.backedgeHook = links.length;
  const selfModified = f.local(I32), la1 = f.local(I32), stop = f.local(I32), verified = f.local(I32);
  f.op(BLOCK, VOID2, BLOCK, VOID2, LOOP, VOID2);
  for (let i2 = 0; i2 < n; i2++) f.op(BLOCK, VOID2);
  for (let i2 = 0; i2 < n; i2++) {
    const { start, variant } = blocks[i2];
    f.get(k.pcOut);
    f.i32(start);
    f.op(I32_EQ);
    if (variant) {
      f.i32(0);
      f.mem(LOAD32, d.memP + 4 * start);
      f.i32(variant.op);
      f.op(I32_EQ, I32_AND);
      if (variant.ext !== void 0) {
        f.i32(0);
        f.mem(LOAD32, d.memP + 4 * start + 4);
        f.i32(variant.ext);
        f.op(I32_EQ, I32_AND);
      }
    }
    f.op(BR_IF, i2);
  }
  f.op(BR, n + 2);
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
    const { start, list, next } = blocks[b], toExit = n - b + 1, toChanged = n - b, toDispatch = n - 1 - b;
    k.resetTemps();
    let at = start;
    const once = b < 32;
    if (once) {
      f.get(verified);
      f.i32(1 << b);
      f.op(I32_AND, I32_EQZ, IF2, VOID2);
    }
    const words = list.flatMap((i2) => i2.ext === void 0 ? [i2.op] : [i2.op, i2.ext]);
    for (let w = 0; w < words.length; w += 2) {
      f.i32(0);
      if (w + 1 < words.length) {
        f.mem(LOAD64, d.memP + 4 * at);
        f.i64(BigInt(words[w]) | BigInt(words[w + 1]) << 32n);
        f.op(I64_NE);
        at += 2;
      } else {
        f.mem(LOAD32, d.memP + 4 * at);
        f.i32(words[w]);
        f.op(I32_NE);
        at++;
      }
      f.op(BR_IF, toChanged + (once ? 1 : 0));
    }
    if (once) {
      f.get(verified);
      f.i32(1 << b);
      f.op(I32_OR);
      f.set(verified);
      f.op(END2);
    }
    f.get(BUDGET);
    f.get(k.done);
    f.op(I32_SUB);
    f.set(stop);
    f.get(stop);
    f.i32(1);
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
      const i2 = list[j], here = at;
      at += i2.words;
      k.resetTemps();
      k.writesMemory = false;
      const exitBefore = () => {
        addDone(j);
        f.i32(here);
        f.set(k.pcOut);
        f.op(BR, toExit + 1);
      };
      if (j) {
        f.get(stop);
        f.i32(j);
        f.op(I32_LE_S, IF2, VOID2);
        exitBefore();
        f.op(END2);
      }
      if (i2.jump >= 9 && i2.jump <= 11) {
        transferOp(k, i2.jump, i2.op);
        continue;
      }
      if (i2.jump >= 18 && i2.jump <= 27) {
        if (!(i2.jump < 22 ? displacementMove(k, i2.jump, i2.op, i2.ext, exitBefore, selfModified) : immediateAlu(k, i2.jump, i2.op, i2.ext)))
          throw new Refused(b, j);
        if (k.writesMemory) {
          f.get(selfModified);
          f.op(IF2, VOID2);
          addDone(j + 1);
          f.i32(at);
          f.set(k.pcOut);
          f.op(BR, toExit + 1);
          f.op(END2);
        }
        continue;
      }
      if (i2.jump === 16 || i2.jump === 17) {
        const r = shiftOp(k, i2.jump === 16, i2.op & 1, i2.op >> 7 & 1, i2.op >> 1 & 63);
        if (!r) throw new Refused(b, j);
        f.get(r.value);
        f.set(r.d ? k.b : k.a);
        k.writes[r.d ? "b" : "a"] = true;
        continue;
      }
      if (i2.jump === 5 && i2.op >> 9 & 1 && k.backedgeHook >= 0 && j === list.length - 1) {
        k.backedges.push(f.bytes.length);
        f.i32(d.dsp);
        f.get(k.done);
        f.i32(j);
        f.op(I32_ADD);
        f.i32(here);
        f.op(CALL);
        unsigned32(f.bytes, k.backedgeHook);
        f.get(k.done);
        f.op(I32_ADD);
        f.set(k.done);
      }
      if (i2.jump) {
        if (j !== list.length - 1 || !jumpOp(k, i2.jump, i2.op, i2.ext, here, i2.words)) throw new Refused(b, j);
        jumped = true;
        continue;
      }
      if (!lowerInstruction(k, i2, exitBefore, selfModified)) throw new Refused(b, j);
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
  f.i32(1);
  f.set(k.codeChanged);
  f.op(END2);
  for (const at of [...k.backedges].reverse()) {
    const stores = new Fn(2);
    storeRegisters(stores, k, d);
    f.bytes.splice(at, 0, ...stores.bytes);
  }
  return assembleRegion(k, d, la1, links, id);
}
function storeRegisters(out, k, d) {
  const R = k.regs, r = k.r, n = k.n;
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
  if (k.used.has("sr")) out.store(STORE32, d.sr, R.sr);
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
  for (const i2 of k.writes.r) out.store(STORE32, d.r + 4 * i2, r[i2]);
  for (const i2 of k.writes.n) out.store(STORE32, d.n + 4 * i2, n[i2]);
  if (k.wroteAny) {
    out.get(k.wrote);
    out.op(IF2, VOID2);
    out.i32(0);
    out.i32(1);
    out.mem(STORE8, d.wrote);
    out.i32(0);
    out.set(k.wrote);
    out.op(END2);
  }
}
function assembleRegion(k, d, la1, links, id) {
  const out = new Fn(2), regs = k, u = k.used, R = regs.regs;
  out.types.push(...k.f.types);
  const x2 = out.local(I64);
  const fail = () => {
    out.get(1);
    out.i32(-1);
    out.get(1);
    out.op(SELECT2, RETURN, END2);
  };
  out.i32(0);
  out.mem(LOAD8U, d.stale + id);
  out.op(IF2, VOID2);
  fail();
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
  for (const [i2, g] of k.agu) {
    const m = d.m + 4 * i2;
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
    out.load(LOAD32, d.mMask + 4 * i2, g.lmask);
    out.load(LOAD32, d.mModulo + 4 * i2, g.lmod);
  }
  const pairIn = (at, lo, hi) => {
    out.i32(0);
    out.mem(LOAD64, at);
    out.set(x2);
    out.get(x2);
    out.op(I32_WRAP);
    out.i32(16777215);
    out.op(I32_AND);
    out.set(lo);
    out.get(x2);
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
  for (let i2 = 0; i2 < 8; i2++) {
    if (u.has("r" + i2)) out.load(LOAD32, d.r + 4 * i2, r[i2]);
    if (u.has("n" + i2)) out.load(LOAD32, d.n + 4 * i2, n[i2]);
  }
  out.load(LOAD32, d.pc, k.pcOut);
  out.get(1);
  out.set(k.done);
  out.insertAt = out.bytes.length;
  out.inserted = k.f.bytes;
  storeRegisters(out, k, d);
  out.store(STORE32, d.pc, k.pcOut);
  links.forEach((target, i2) => {
    out.get(k.pcOut);
    out.i32(target);
    out.op(I32_EQ);
    out.get(k.pcOut);
    out.get(la1);
    out.op(I32_NE, I32_AND, IF2, VOID2);
    out.get(0);
    out.get(k.done);
    out.bytes.push(RETURN_CALL);
    unsigned32(out.bytes, i2);
    out.op(END2);
  });
  out.i32(-2);
  out.get(k.done);
  out.get(k.codeChanged);
  out.get(k.done);
  out.op(I32_EQZ, I32_AND, SELECT2);
  return out;
}
function compileRegion(memory, descAt, pc, classify, covered = /* @__PURE__ */ new Set(), volatile = /* @__PURE__ */ new Map(), id = 0, backedge = false) {
  const found = /* @__PURE__ */ new Set();
  const view = new DataView(memory.buffer), d = readDesc(view, descAt);
  const sr = view.getUint32(d.sr, true);
  const loop = sr & d.lf ? {
    la1: view.getUint32(d.la, true) + 1,
    start: Number(view.getBigUint64(d.ss + 8 * (view.getUint32(d.sp, true) & 15), true) >> 24n & 0xffffffn)
  } : null;
  let blocks = discover(view, d, pc, classify, loop, covered, found, volatile);
  const links = [...found];
  for (let attempt = 0; attempt < 32 && blocks.length && blocks[0].start === pc; attempt++) {
    try {
      const fn = lowerRegion(view, d, blocks, links, id, backedge);
      const code = [];
      for (const b of blocks) {
        let at = b.start;
        for (const i2 of b.list) {
          if (!(b.variant && at === b.start)) code.push([at, { op: i2.op, ext: i2.ext }]);
          at += i2.words;
        }
      }
      return { fn, starts: blocks.map((b) => b.start), links, code };
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      const b = blocks[error.block];
      if (error.index === 0) {
        blocks = blocks.filter((_, i2) => i2 !== error.block);
        continue;
      }
      b.list = b.list.slice(0, error.index);
      b.words = b.list.reduce((n, i2) => n + i2.words, 0);
      b.next = b.start + b.words;
    }
  }
  return null;
}
function createDspJit({ realtime = false } = {}) {
  const stats = { compiled: 0, reused: 0, refused: 0, generatedBytes: 0, compileMs: 0, patched: 0, retired: 0, deferred: 0 };
  let budget = 8, refilled = 0;
  const byEntry = /* @__PURE__ */ new Map(), regions = /* @__PURE__ */ new WeakMap();
  const seen = /* @__PURE__ */ new Map(), volatile = /* @__PURE__ */ new Map(), live2 = /* @__PURE__ */ new Set();
  let nextId = 1;
  const drop = (entry) => {
    for (const start of entry.starts) if (byEntry.get(start) === entry) byEntry.delete(start);
    live2.delete(entry);
  };
  const retire = (view, stale, entry) => {
    view.setUint8(stale + entry.id, 1);
    stats.retired++;
    drop(entry);
  };
  function compileAt(memory, desc, pc, classify, backedge) {
    const t = performance.now(), view = new DataView(memory.buffer), stale = view.getUint32(desc + 4 * 28, true);
    const id = nextId;
    nextId = nextId % 65535 + 1;
    view.setUint8(stale + id, 0);
    const compile2 = () => compileRegion(memory, desc, pc, classify, tailCalls ? byEntry : /* @__PURE__ */ new Set(), volatile, id, !!backedge);
    let region = compile2();
    if (!region) {
      stats.refused++;
      return null;
    }
    const changed = region.code.filter(([at, v]) => {
      const was = seen.get(at);
      return was !== void 0 && !sameVariant(was, v);
    });
    if (changed.length && changed.length <= 4) {
      for (const [at, v] of changed) {
        let versions = volatile.get(at);
        if (!versions) {
          volatile.set(at, versions = [seen.get(at)]);
          stats.patched++;
        }
        if (versions.length < 4 && !versions.some((w) => sameVariant(w, v))) versions.push(v);
        for (const holder of [...live2].filter((r) => r.code.includes(at))) {
          retire(view, stale, holder);
          for (const linker of holder.linkers) retire(view, stale, linker);
        }
      }
      region = compile2();
      if (!region) {
        stats.refused++;
        return null;
      }
    }
    for (const [at, v] of region.code) seen.set(at, v);
    const bytes = moduleBytes(region.fn, memory.buffer instanceof SharedArrayBuffer, region.links.length, !!backedge);
    const imports = { m: memory };
    if (backedge) imports.b = backedge;
    region.links.forEach((target, i2) => {
      imports["f" + i2] = byEntry.get(target).run;
    });
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), { e: imports });
    const entry = { run: instance.exports.run, starts: region.starts, id, code: region.code.map(([at]) => at), linkers: /* @__PURE__ */ new Set() };
    regions.set(entry.run, entry);
    for (const target of region.links) byEntry.get(target).linkers.add(entry);
    for (const start of entry.starts) if (!byEntry.has(start)) byEntry.set(start, entry);
    live2.add(entry);
    stats.compiled++;
    stats.generatedBytes += bytes.length;
    stats.compileMs += performance.now() - t;
    return entry.run;
  }
  return {
    stats,
    options: {
      defussDspCompile(memory, desc, pc, classify, backedge) {
        const hit = byEntry.get(pc);
        if (hit) {
          stats.reused++;
          return hit.run;
        }
        if (realtime) {
          const now = performance.now();
          budget = Math.min(8, budget + (now - refilled) / 4);
          refilled = now;
          if (budget < 0) {
            stats.deferred++;
            return false;
          }
        }
        const t = performance.now();
        try {
          return compileAt(memory, desc, pc, classify, backedge);
        } finally {
          if (realtime) budget -= performance.now() - t;
        }
      },
      /** A holder dropped the region (changed code or modes): later compiles at its block starts start fresh. */
      defussDspRelease(run) {
        const entry = regions.get(run);
        if (entry) drop(entry);
      }
    }
  };
}
var I32, I64, MASK56, IF2, ELSE2, END2, BR, BR_IF, RETURN, CALL, RETURN_CALL, BLOCK, LOOP, VOID2, SELECT2, LOCAL_TEE, I32_EQZ, I32_EQ, I32_NE, I32_LT_S, I32_LT_U, I32_GT_U, I32_LE_S, I32_GE_U, I64_EQZ, I64_NE, I64_LT_S, I64_GT_S, I64_GT_U, I32_ADD, I32_SUB, I32_AND, I32_OR, I32_XOR, I32_SHL, I32_SHR_S, I32_SHR_U, I64_ADD, I64_SUB, I64_MUL, I64_AND, I64_OR, I64_XOR, I64_SHL, I64_SHR_S, I64_SHR_U, I32_WRAP, I64_EXTEND_S, I64_EXTEND_U, LOAD32, LOAD64, LOAD8U, STORE32, STORE64, STORE8, C, V, Z, N, U, E, L, S, SR_S1, Fn, INLINE, EXTENDED, isJump, Block, ACC_A, ACC_B, EE, FF, Refused, tailCalls, sameVariant;
var init_dsp563 = __esm({
  "src/jit/dsp563.ts"() {
    "use strict";
    init_wasm();
    I32 = 127;
    I64 = 126;
    MASK56 = 0xffffffffffffffn;
    IF2 = 4;
    ELSE2 = 5;
    END2 = 11;
    BR = 12;
    BR_IF = 13;
    RETURN = 15;
    CALL = 16;
    RETURN_CALL = 18;
    BLOCK = 2;
    LOOP = 3;
    VOID2 = 64;
    SELECT2 = 27;
    LOCAL_TEE = 34;
    I32_EQZ = 69;
    I32_EQ = 70;
    I32_NE = 71;
    I32_LT_S = 72;
    I32_LT_U = 73;
    I32_GT_U = 75;
    I32_LE_S = 76;
    I32_GE_U = 79;
    I64_EQZ = 80;
    I64_NE = 82;
    I64_LT_S = 83;
    I64_GT_S = 85;
    I64_GT_U = 86;
    I32_ADD = 106;
    I32_SUB = 107;
    I32_AND = 113;
    I32_OR = 114;
    I32_XOR = 115;
    I32_SHL = 116;
    I32_SHR_S = 117;
    I32_SHR_U = 118;
    I64_ADD = 124;
    I64_SUB = 125;
    I64_MUL = 126;
    I64_AND = 131;
    I64_OR = 132;
    I64_XOR = 133;
    I64_SHL = 134;
    I64_SHR_S = 135;
    I64_SHR_U = 136;
    I32_WRAP = 167;
    I64_EXTEND_S = 172;
    I64_EXTEND_U = 173;
    LOAD32 = 40;
    LOAD64 = 41;
    LOAD8U = 45;
    STORE32 = 54;
    STORE64 = 55;
    STORE8 = 58;
    C = 1;
    V = 2;
    Z = 4;
    N = 8;
    U = 16;
    E = 32;
    L = 64;
    S = 128;
    SR_S1 = 2048;
    Fn = class {
      constructor(params = 1) {
        this.params = params;
      }
      params;
      bytes = [];
      types = [];
      /** Bytes of another function body spliced in at `insertAt` when encoding, without copying them here. */
      inserted = [];
      insertAt = 0;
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
        const size2 = [];
        unsigned32(size2, head.length + this.bytes.length + this.inserted.length + 1);
        return { size: size2, head, body: [this.bytes.slice(0, this.insertAt), this.inserted, this.bytes.slice(this.insertAt)] };
      }
    };
    INLINE = /* @__PURE__ */ new Set([9, 10, 11, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
    EXTENDED = /* @__PURE__ */ new Set([7, 8, 20, 21, 23, 25, 27]);
    isJump = (kind) => kind !== 0 && !INLINE.has(kind);
    Block = class {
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
      f = new Fn(2);
      // (budget, instructions already run by the regions that tail-called this one)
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
      /** 1 when a block's words no longer match P memory. */
      codeChanged = this.f.local(I32);
      r;
      n;
      agu = /* @__PURE__ */ new Map();
      t32 = [];
      t64 = [];
      used32 = 0;
      used64 = 0;
      writes = { x: false, y: false, a: false, b: false, ccr: false, stack: false, lc: false, r: /* @__PURE__ */ new Set(), n: /* @__PURE__ */ new Set() };
      /** The current instruction wrote memory that can hold this region's code (bridged P); reset per instruction. */
      writesMemory = false;
      /** 1 once a memory or stack write of this call changed a value; the epilogue reports it to the polling tracker. */
      wrote = this.f.local(I32);
      wroteAny = false;
      /** Scale-up mode (SR S1) as compiled; the entry guard requires it unchanged. */
      s1;
      /** Back-edge hook call sites: where their register stores go once the region's writes are known. */
      backedges = [];
      /** Function index of the imported back-edge hook, or -1 when backward short Bcc stays with the fast loop. */
      backedgeHook = -1;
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
      aguOf(i2) {
        let g = this.agu.get(i2);
        if (!g) {
          const m = this.view.getUint32(this.d.m + 4 * i2, true), t = m & 65535;
          g = {
            m,
            mask: this.view.getUint32(this.d.mMask + 4 * i2, true),
            modulo: this.view.getUint32(this.d.mModulo + 4 * i2, true),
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
          this.agu.set(i2, g);
        }
        return (g.m & 65535) === 0 ? null : g;
      }
    };
    ACC_A = 14;
    ACC_B = 15;
    EE = [4, 5, ACC_A, ACC_B];
    FF = [6, 7, ACC_A, ACC_B];
    Refused = class {
      constructor(block, index) {
        this.block = block;
        this.index = index;
      }
      block;
      index;
    };
    tailCalls = WebAssembly.validate(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 6, 1, 4, 0, 18, 0, 11));
    sameVariant = (a, b) => a.op === b.op && a.ext === b.ext;
  }
});

// src/rate.ts
function coefficients(inputRate, outputRate) {
  const key = `${inputRate}/${outputRate}`;
  const saved = tableCache.get(key);
  if (saved) return saved;
  const table = new Float32Array(TAPS * PHASES);
  const cutoff = 0.94 * Math.min(1, outputRate / inputRate);
  for (let p = 0; p < PHASES; p++) {
    let sum = 0;
    for (let k = 0; k < TAPS; k++) {
      const x2 = k - delay + p / PHASES;
      const window2 = 0.42 - 0.5 * Math.cos(2 * Math.PI * k / (TAPS - 1)) + 0.08 * Math.cos(4 * Math.PI * k / (TAPS - 1));
      const weight = window2 * (x2 === 0 ? cutoff : Math.sin(Math.PI * cutoff * x2) / (Math.PI * x2));
      table[p * TAPS + k] = weight;
      sum += weight;
    }
    for (let k = 0; k < TAPS; k++) table[p * TAPS + k] /= sum;
  }
  if (tableCache.size >= 8) tableCache.delete(tableCache.keys().next().value);
  tableCache.set(key, table);
  return table;
}
var TAPS, PHASES, delay, tableCache, RateConverter;
var init_rate = __esm({
  "src/rate.ts"() {
    "use strict";
    TAPS = 96;
    PHASES = 512;
    delay = (TAPS - 1) / 2;
    tableCache = /* @__PURE__ */ new Map();
    RateConverter = class {
      constructor(inputRate, outputRate) {
        this.inputRate = inputRate;
        this.outputRate = outputRate;
        if (![inputRate, outputRate].every((x2) => Number.isSafeInteger(x2) && x2 >= 8e3 && x2 <= 192e3)) throw new RangeError("Unsupported PCM rate");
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
            for (let i2 = 0; i2 < n; i2++) {
              left[offset + i2] = pcm[2 * i2];
              right[offset + i2] = pcm[2 * i2 + 1];
            }
          } else {
            const needed = Math.floor((this.phase + n * this.inputRate) / this.outputRate);
            const pcm = needed ? pull(needed) : null;
            const table = this.table, hl = this.l, hr = this.r, inputRate = this.inputRate, outputRate = this.outputRate;
            let at = 0, phase2 = this.phase, cursor = this.cursor;
            for (let i2 = 0; i2 < n; i2++) {
              phase2 += inputRate;
              while (phase2 >= outputRate) {
                phase2 -= outputRate;
                if (--cursor < 0) cursor = TAPS - 1;
                hl[cursor] = hl[cursor + TAPS] = pcm[at++];
                hr[cursor] = hr[cursor + TAPS] = pcm[at++];
              }
              const base2 = TAPS * Math.floor(phase2 * PHASES / outputRate);
              let l = 0, r = 0;
              for (let k = 0; k < TAPS; k += 16) {
                const t = base2 + k, h2 = cursor + k;
                let w = table[t];
                l += w * hl[h2];
                r += w * hr[h2];
                w = table[t + 1];
                l += w * hl[h2 + 1];
                r += w * hr[h2 + 1];
                w = table[t + 2];
                l += w * hl[h2 + 2];
                r += w * hr[h2 + 2];
                w = table[t + 3];
                l += w * hl[h2 + 3];
                r += w * hr[h2 + 3];
                w = table[t + 4];
                l += w * hl[h2 + 4];
                r += w * hr[h2 + 4];
                w = table[t + 5];
                l += w * hl[h2 + 5];
                r += w * hr[h2 + 5];
                w = table[t + 6];
                l += w * hl[h2 + 6];
                r += w * hr[h2 + 6];
                w = table[t + 7];
                l += w * hl[h2 + 7];
                r += w * hr[h2 + 7];
                w = table[t + 8];
                l += w * hl[h2 + 8];
                r += w * hr[h2 + 8];
                w = table[t + 9];
                l += w * hl[h2 + 9];
                r += w * hr[h2 + 9];
                w = table[t + 10];
                l += w * hl[h2 + 10];
                r += w * hr[h2 + 10];
                w = table[t + 11];
                l += w * hl[h2 + 11];
                r += w * hr[h2 + 11];
                w = table[t + 12];
                l += w * hl[h2 + 12];
                r += w * hr[h2 + 12];
                w = table[t + 13];
                l += w * hl[h2 + 13];
                r += w * hr[h2 + 13];
                w = table[t + 14];
                l += w * hl[h2 + 14];
                r += w * hr[h2 + 14];
                w = table[t + 15];
                l += w * hl[h2 + 15];
                r += w * hr[h2 + 15];
              }
              left[offset + i2] = l;
              right[offset + i2] = r;
            }
            this.phase = phase2;
            this.cursor = cursor;
          }
          offset += n;
          count -= n;
        }
      }
    };
  }
});

// src/device.ts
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
async function openDevice(model2, firmware2, outputRate, assets, mode = "jit", realtime = false) {
  if (model2 === "nord2x") throw new Error("Nord Lead 2X has no qualified JIT backend in this release");
  if (mode !== "jit" && mode !== "interpreter" && !(model2 === "jp8000" && mode === "desktop-jit")) throw new RangeError("Unsupported execution mode");
  if (!Number.isSafeInteger(outputRate) || outputRate < 8e3 || outputRate > 192e3) throw new RangeError("Unsupported output rate");
  const owned = new Uint8Array(firmware2);
  if (await identifyFirmware(owned) !== model2) throw new Error("Firmware belongs to a different instrument");
  const def = devices[model2];
  const [factory, wasmBinary] = await Promise.all([
    import(new URL(`${def.name}_engine.mjs`, assets).href),
    readWasm(new URL(`${def.name}_engine.wasm`, assets))
  ]);
  const esp = model2 === "jp8000" && mode !== "interpreter" ? createEspJit(mode === "desktop-jit" ? "desktop" : "cycle") : void 0;
  const dsp = model2 === "virus-b" && mode === "jit" ? createDspJit({ realtime }) : void 0;
  const mod = await factory.default({ wasmBinary, noInitialRun: true, print() {
  }, ...esp?.options, ...dsp?.options });
  if (model2 === "virus-b") {
    if (mode === "jit" && !mod._va_virus_jit_mode) throw new Error("Virus engine lacks its JIT entry point");
    mod._va_virus_jit_mode?.(mode === "jit" ? 1 : 0);
  }
  const handle = mod._gmr_create(def.id, outputRate);
  if (!handle) throw new Error("Device allocation failed");
  const pointers = [];
  function alloc(size2) {
    const ptr = mod._malloc(size2);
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
var devices;
var init_device = __esm({
  "src/device.ts"() {
    "use strict";
    init_esp();
    init_dsp563();
    init_rate();
    devices = {
      jp8000: { id: 4, name: "je8086", hash: "d2c7f2ccf457553c5c05b2095a187f700e481c67a4bbde1ef793f5241f7d3061" },
      "virus-b": { id: 0, name: "osirus", hash: "7cced72a1465feca71163117934082386da5799eedd48150be2fa6e00962242f" }
    };
  }
});

// src/transport/offline.ts
var OfflineVaSynth;
var init_offline = __esm({
  "src/transport/offline.ts"() {
    "use strict";
    init_device();
    init_session();
    init_events();
    OfflineVaSynth = class _OfflineVaSynth extends Session {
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
        const { model: model2, firmware: firmware2, sampleRate, mode } = options;
        if (!Number.isSafeInteger(sampleRate) || sampleRate < 8e3 || sampleRate > 192e3) throw new RangeError("Unsupported output rate");
        const preroll = validatePreroll(options.prerollFrames ?? 0, sampleRate);
        const synth = new _OfflineVaSynth(await openDevice(model2, firmware2, sampleRate, assetURL(options.assetBase), mode), preroll, sampleRate);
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
  }
});

// src/transport/index.ts
var init_transport = __esm({
  "src/transport/index.ts"() {
    "use strict";
    init_live();
    init_offline();
  }
});

// src/index.ts
var src_exports = {};
__export(src_exports, {
  OfflineVaSynth: () => OfflineVaSynth,
  VaSynth: () => VaSynth,
  identifyFirmware: () => identifyFirmware
});
var init_src = __esm({
  "src/index.ts"() {
    "use strict";
    init_transport();
    init_device();
  }
});

// node_modules/defuss-morph/dist/index.mjs
var dist_exports = {};
__export(dist_exports, {
  CAPTURE_ONLY_EVENTS: () => CAPTURE_ONLY_EVENTS,
  CLASS_ATTRIBUTE_NAME: () => CLASS_ATTRIBUTE_NAME,
  COMMENT_TYPE: () => COMMENT_TYPE,
  DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE: () => DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE,
  DEFAULT_TRANSITION_CONFIG: () => DEFAULT_TRANSITION_CONFIG,
  FROM_DOM_MARKER: () => FROM_DOM_MARKER,
  Fragment: () => Fragment,
  REF_ATTRIBUTE_NAME: () => REF_ATTRIBUTE_NAME,
  Reactive: () => Reactive,
  XLINK_ATTRIBUTE_NAME: () => XLINK_ATTRIBUTE_NAME,
  XMLNS_ATTRIBUTE_NAME: () => XMLNS_ATTRIBUTE_NAME,
  applyStyles: () => applyStyles,
  areDomNodesEqual: () => areDomNodesEqual,
  clearDelegatedEvents: () => clearDelegatedEvents,
  clearDelegatedEventsDeep: () => clearDelegatedEventsDeep,
  createRef: () => createRef,
  domNodeToVNode: () => domNodeToVNode,
  getMimeType: () => getMimeType,
  getRegisteredEventKeys: () => getRegisteredEventKeys,
  getRegisteredEventTypes: () => getRegisteredEventTypes,
  getRenderer: () => getRenderer,
  getTransitionStyles: () => getTransitionStyles,
  h: () => h,
  handleLifecycleEventsForOnMount: () => handleLifecycleEventsForOnMount,
  htmlStringToVNodes: () => htmlStringToVNodes,
  installReactive: () => installReactive,
  isCommentVNode: () => isCommentVNode,
  isHTML: () => isHTML,
  isMarkup: () => isMarkup,
  isRef: () => isRef,
  isSVG: () => isSVG,
  jsx: () => jsx,
  jsxDEV: () => jsxDEV,
  jsxs: () => jsxs,
  morph: () => morph,
  nsMap: () => nsMap,
  observeUnmount: () => observeUnmount,
  onClearDelegatedEvents: () => onClearDelegatedEvents,
  parseDOM: () => parseDOM,
  parseEventPropName: () => parseEventPropName,
  performTransition: () => performTransition,
  queueCallback: () => queueCallback,
  reactive: () => reactive,
  registerDelegatedEvent: () => registerDelegatedEvent,
  removeDelegatedEvent: () => removeDelegatedEvent,
  removeDelegatedEventByKey: () => removeDelegatedEventByKey,
  renderMarkup: () => renderMarkup,
  replaceDomWithVdom: () => replaceDomWithVdom,
  resolveGlobals: () => resolveGlobals,
  templateContent: () => templateContent,
  updateDomWithVdom: () => updateDomWithVdom
});
var queueCallback = (cb) => (...args) => queueMicrotask(() => cb(...args));
var CAPTURE_ONLY_EVENTS = /* @__PURE__ */ new Set([
  "focus",
  "blur",
  "scroll",
  "mouseenter",
  "mouseleave"
  // Note: focusin/focusout DO bubble, so they're not included here
]);
var elementHandlerMap = /* @__PURE__ */ new WeakMap();
var slotListeners = /* @__PURE__ */ new WeakMap();
var activeDispatches = /* @__PURE__ */ new WeakMap();
var parseEventPropName = (propName) => {
  if (!propName.startsWith("on")) return null;
  const raw = propName.slice(2);
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const isCapture = lower.endsWith("capture");
  const eventType = isCapture ? lower.slice(0, -"capture".length) : lower;
  if (!eventType) return null;
  return { eventType, capture: isCapture };
};
var getOrCreateElementHandlers = (el2) => {
  const existing = elementHandlerMap.get(el2);
  if (existing) return existing;
  const created = /* @__PURE__ */ new Map();
  elementHandlerMap.set(el2, created);
  return created;
};
var runSlot = (target, eventType, phase2, event) => {
  const handler = elementHandlerMap.get(target)?.get(eventType)?.[phase2];
  if (!handler) return;
  const dispatchKey = `${eventType}:${phase2}`;
  let active = activeDispatches.get(target);
  if (active?.has(dispatchKey)) return;
  if (!active) {
    active = /* @__PURE__ */ new Set();
    activeDispatches.set(target, active);
  }
  active.add(dispatchKey);
  try {
    handler.call(target, event);
  } finally {
    active.delete(dispatchKey);
  }
};
var setSlot = (target, eventType, phase2, entry, handler) => {
  entry[phase2] = handler;
  const key = `${eventType}:${phase2}`;
  const capture = phase2 === "capture";
  let byKey = slotListeners.get(target);
  const installed2 = byKey?.get(key);
  if (handler && !installed2) {
    if (!byKey) {
      byKey = /* @__PURE__ */ new Map();
      slotListeners.set(target, byKey);
    }
    const trampoline = (event) => runSlot(target, eventType, phase2, event);
    byKey.set(key, trampoline);
    target.addEventListener(eventType, trampoline, capture);
  } else if (!handler && installed2) {
    byKey.delete(key);
    target.removeEventListener(eventType, installed2, capture);
  }
};
var clearPhase = (target, eventType, entry, phase2) => {
  setSlot(target, eventType, phase2, entry, void 0);
  const setKey = phase2 === "capture" ? "captureSet" : "bubbleSet";
  for (const handler of entry[setKey] ?? [])
    target.removeEventListener(eventType, handler, phase2 === "capture");
  entry[setKey] = void 0;
};
var registerDelegatedEvent = (element, eventType, handler, options = {}) => {
  const capture = options.capture || CAPTURE_ONLY_EVENTS.has(eventType);
  const phase2 = capture ? "capture" : "bubble";
  const byEvent = getOrCreateElementHandlers(element);
  const entry = byEvent.get(eventType) ?? {};
  byEvent.set(eventType, entry);
  if (options.multi) {
    const setKey = capture ? "captureSet" : "bubbleSet";
    const set = entry[setKey] ??= /* @__PURE__ */ new Set();
    if (!set.has(handler)) {
      set.add(handler);
      element.addEventListener(eventType, handler, capture);
    }
  } else {
    setSlot(element, eventType, phase2, entry, handler);
  }
};
var isEntryEmpty = (entry) => !entry.capture && !entry.bubble && (!entry.captureSet || entry.captureSet.size === 0) && (!entry.bubbleSet || entry.bubbleSet.size === 0);
var removeDelegatedEvent = (target, eventType, handler, _options = {}) => {
  const byEvent = elementHandlerMap.get(target);
  if (!byEvent) return;
  const entry = byEvent.get(eventType);
  if (!entry) return;
  if (handler) {
    for (const phase2 of ["capture", "bubble"]) {
      const set = phase2 === "capture" ? entry.captureSet : entry.bubbleSet;
      if (set?.delete(handler))
        target.removeEventListener(eventType, handler, phase2 === "capture");
      if (entry[phase2] === handler)
        setSlot(target, eventType, phase2, entry, void 0);
    }
  } else {
    clearPhase(target, eventType, entry, "capture");
    clearPhase(target, eventType, entry, "bubble");
  }
  if (isEntryEmpty(entry)) {
    byEvent.delete(eventType);
  }
};
var clearHooks = /* @__PURE__ */ new Set();
var onClearDelegatedEvents = (hook) => {
  clearHooks.add(hook);
  return () => {
    clearHooks.delete(hook);
  };
};
var clearDelegatedEvents = (target) => {
  const byEvent = elementHandlerMap.get(target);
  if (byEvent) {
    for (const [eventType, entry] of byEvent) {
      clearPhase(target, eventType, entry, "capture");
      clearPhase(target, eventType, entry, "bubble");
    }
    byEvent.clear();
  }
  for (const hook of clearHooks) hook(target);
};
var clearDelegatedEventsDeep = (root) => {
  clearDelegatedEvents(root);
  const doc = root.ownerDocument;
  if (!doc) return;
  const walker = doc.createTreeWalker(
    root,
    1
    /* NodeFilter.SHOW_ELEMENT */
  );
  let node = walker.nextNode();
  while (node) {
    clearDelegatedEvents(node);
    node = walker.nextNode();
  }
};
var getRegisteredEventTypes = (element) => {
  const byEvent = elementHandlerMap.get(element);
  if (!byEvent) return /* @__PURE__ */ new Set();
  return new Set(byEvent.keys());
};
var getRegisteredEventKeys = (element) => {
  const byEvent = elementHandlerMap.get(element);
  if (!byEvent) return /* @__PURE__ */ new Set();
  const keys2 = /* @__PURE__ */ new Set();
  for (const [eventType, entry] of byEvent) {
    if (entry.bubble || entry.bubbleSet?.size) keys2.add(`${eventType}:bubble`);
    if (entry.capture || entry.captureSet?.size)
      keys2.add(`${eventType}:capture`);
  }
  return keys2;
};
var removeDelegatedEventByKey = (element, eventType, phase2) => {
  const byEvent = elementHandlerMap.get(element);
  if (!byEvent) return;
  const entry = byEvent.get(eventType);
  if (!entry) return;
  clearPhase(element, eventType, entry, phase2);
  if (isEntryEmpty(entry)) byEvent.delete(eventType);
};
var FROM_DOM_MARKER = /* @__PURE__ */ Symbol("defuss-morph.from-dom");
var COMMENT_TYPE = "#comment";
var isCommentVNode = (value) => !!value && typeof value === "object" && value.type === COMMENT_TYPE;
var HTML_BOOLEAN_ATTRIBUTES = /* @__PURE__ */ new Set([
  "allowfullscreen",
  "async",
  "autofocus",
  "autoplay",
  "checked",
  "controls",
  "default",
  "defer",
  "disabled",
  "formnovalidate",
  "hidden",
  "inert",
  "ismap",
  "itemscope",
  "loop",
  "multiple",
  "muted",
  "nomodule",
  "novalidate",
  "open",
  "playsinline",
  "readonly",
  "required",
  "reversed",
  "selected"
]);
var domAttributeToVNodeValue = (attr) => HTML_BOOLEAN_ATTRIBUTES.has(attr.name.toLowerCase()) ? true : attr.value;
function parseDOM(input2, type, Parser) {
  return new Parser().parseFromString(input2, type);
}
function isSVG(input2, Parser) {
  const doc = parseDOM(input2, "image/svg+xml", Parser);
  if (!doc.documentElement) return false;
  return doc.documentElement.nodeName.toLowerCase() === "svg";
}
function isHTML(input2, Parser) {
  const doc = parseDOM(input2, "text/html", Parser);
  return doc.documentElement.querySelectorAll("*").length > 2;
}
var isMarkup = (input2, Parser) => input2.indexOf("<") > -1 && input2.indexOf(">") > -1 && (isHTML(input2, Parser) || isSVG(input2, Parser));
function renderMarkup(markup, Parser, doc) {
  const parsed = doc ? doc : parseDOM(markup, getMimeType(markup, Parser), Parser);
  if (parsed.body) return Array.from(parsed.body.childNodes);
  return parsed.documentElement ? [parsed.documentElement] : [];
}
function getMimeType(input2, Parser) {
  if (isSVG(input2, Parser)) {
    return "image/svg+xml";
  }
  return "text/html";
}
var templateContent = (element) => element.localName === "template" ? element.content : void 0;
function domNodeToVNode(node) {
  if (node.nodeType === 3) {
    return node.nodeValue || "";
  }
  if (node.nodeType === 1) {
    const element = node;
    const attributes = {};
    for (let i2 = 0; i2 < element.attributes.length; i2++) {
      const attr = element.attributes[i2];
      attributes[attr.name] = domAttributeToVNodeValue(attr);
    }
    const children = [];
    for (let child = (templateContent(element) ?? element).firstChild; child; child = child.nextSibling) {
      children.push(domNodeToVNode(child));
    }
    attributes[FROM_DOM_MARKER] = true;
    return { type: element.localName, attributes, children };
  }
  if (node.nodeType === 8) {
    return { type: COMMENT_TYPE, value: node.nodeValue ?? "" };
  }
  return "";
}
var inertDocuments = /* @__PURE__ */ new WeakMap();
var DOCUMENT_START = /^\s*(?:<!--[\s\S]*?-->\s*)*<(?:!doctype|html|head|body)[\s>/]/i;
function htmlStringToVNodes(html, Parser) {
  if (DOCUMENT_START.test(html)) {
    return toVNodes(new Parser().parseFromString(html, "text/html").body.childNodes);
  }
  let inert = inertDocuments.get(Parser);
  if (!inert) {
    inert = new Parser().parseFromString("", "text/html");
    inertDocuments.set(Parser, inert);
  }
  const template = inert.createElement("template");
  template.innerHTML = html;
  return toVNodes(template.content.childNodes);
}
function toVNodes(nodes) {
  const vNodes = [];
  for (let i2 = 0; i2 < nodes.length; i2++) {
    const vnode = domNodeToVNode(nodes[i2]);
    if (vnode !== "") vNodes.push(vnode);
  }
  return vNodes;
}
var CLASS_ATTRIBUTE_NAME = "class";
var XLINK_ATTRIBUTE_NAME = "xlink";
var XMLNS_ATTRIBUTE_NAME = "xmlns";
var REF_ATTRIBUTE_NAME = "ref";
var DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE = "dangerouslySetInnerHTML";
var nsMap = {
  [XMLNS_ATTRIBUTE_NAME]: "http://www.w3.org/2000/xmlns/",
  [XLINK_ATTRIBUTE_NAME]: "http://www.w3.org/1999/xlink",
  svg: "http://www.w3.org/2000/svg"
};
var observeUnmount = (domNode, onUnmount) => {
  if (!domNode || typeof onUnmount !== "function") {
    throw new Error(
      "Invalid arguments. Ensure domNode and onUnmount are valid."
    );
  }
  if (typeof MutationObserver === "undefined") {
    return;
  }
  let parentNode = domNode.parentNode;
  if (!parentNode) {
    throw new Error("The provided domNode does not have a parentNode.");
  }
  const observer = new MutationObserver((mutationsList) => {
    for (const mutation of mutationsList) {
      if (mutation.removedNodes.length > 0) {
        for (const removedNode of mutation.removedNodes) {
          if (removedNode === domNode) {
            queueMicrotask(() => {
              if (!domNode.isConnected) {
                onUnmount();
                observer.disconnect();
                return;
              }
              const newParent = domNode.parentNode;
              if (newParent && newParent !== parentNode) {
                parentNode = newParent;
                observer.disconnect();
                observer.observe(parentNode, { childList: true });
              }
            });
            return;
          }
        }
      }
    }
  });
  observer.observe(parentNode, { childList: true });
};
var unmountObserved = /* @__PURE__ */ new WeakSet();
var handleLifecycleEventsForOnMount = (newEl) => {
  if (typeof newEl?.$onMount === "function") {
    newEl.$onMount(newEl);
    newEl.$onMount = null;
  }
  if (typeof newEl?.$onUnmount === "function" && !unmountObserved.has(newEl)) {
    unmountObserved.add(newEl);
    observeUnmount(newEl, () => {
      unmountObserved.delete(newEl);
      newEl.$onUnmount?.(newEl);
    });
  }
};
var getRenderer = (document2) => {
  const renderer = {
    hasElNamespace: (domElement) => domElement.namespaceURI === nsMap.svg,
    hasSvgNamespace: (parentElement, type) => renderer.hasElNamespace(parentElement) && type !== "STYLE" && type !== "SCRIPT",
    createElementOrElements: (virtualNode, parentDomElement) => {
      if (Array.isArray(virtualNode)) {
        return renderer.createChildElements(virtualNode, parentDomElement);
      }
      if (typeof virtualNode === "string" || typeof virtualNode === "number") {
        return renderer.createTextNode(String(virtualNode), parentDomElement);
      }
      if (typeof virtualNode !== "undefined") {
        return renderer.createElement(virtualNode, parentDomElement);
      }
      return renderer.createTextNode("", parentDomElement);
    },
    createElement: (virtualNode, parentDomElement) => {
      let newEl;
      if (isCommentVNode(virtualNode)) {
        const comment = document2.createComment(virtualNode.value ?? "");
        parentDomElement?.appendChild(comment);
        return comment;
      }
      if (typeof virtualNode === "function" && virtualNode.constructor.name === "AsyncFunction") {
        newEl = document2.createElement("div");
      } else if (typeof virtualNode === "object" && virtualNode !== null && "type" in virtualNode) {
        const vNode = virtualNode;
        if (typeof vNode.type === "function") {
          newEl = document2.createElement("div");
          newEl.innerText = `FATAL ERROR: ${vNode.type._error}`;
        } else if (
          // SVG support
          typeof vNode.type === "string" && vNode.type.toUpperCase() === "SVG" || parentDomElement && renderer.hasSvgNamespace(
            parentDomElement,
            typeof vNode.type === "string" ? vNode.type.toUpperCase() : ""
          )
        ) {
          newEl = document2.createElementNS(nsMap.svg, vNode.type);
        } else {
          newEl = document2.createElement(vNode.type);
        }
        if (vNode.attributes) {
          renderer.setAttributes(vNode, newEl);
          if (vNode.attributes.dangerouslySetInnerHTML) {
            newEl.innerHTML = vNode.attributes.dangerouslySetInnerHTML.__html;
          }
        }
        if (vNode.children && !vNode.attributes?.dangerouslySetInnerHTML) {
          renderer.createChildElements(
            vNode.children,
            templateContent(newEl) ?? newEl
          );
        }
      }
      if (newEl && parentDomElement) {
        parentDomElement.appendChild(newEl);
        handleLifecycleEventsForOnMount(newEl);
      }
      return newEl;
    },
    createTextNode: (text, domElement) => {
      const node = document2.createTextNode(text.toString());
      if (domElement) {
        domElement.appendChild(node);
      }
      return node;
    },
    createChildElements: (virtualChildren, domElement) => {
      const children = [];
      for (let i2 = 0; i2 < virtualChildren.length; i2++) {
        const virtualChild = virtualChildren[i2];
        if (typeof virtualChild === "boolean") {
          continue;
        }
        if (virtualChild === null || typeof virtualChild !== "object" && typeof virtualChild !== "function") {
          children.push(
            renderer.createTextNode(
              (typeof virtualChild === "undefined" || virtualChild === null ? "" : virtualChild).toString(),
              domElement
            )
          );
        } else {
          children.push(
            renderer.createElement(virtualChild, domElement)
          );
        }
      }
      return children;
    },
    setAttribute: (name, value, domElement) => {
      if (typeof value === "undefined") return;
      if (name === DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE) return;
      if (value === null) {
        if (name === "key") {
          delete domElement._defussKey;
          return;
        }
        if (name === REF_ATTRIBUTE_NAME || parseEventPropName(name)) return;
        const attr = name === "className" ? CLASS_ATTRIBUTE_NAME : name;
        const nsEnd = attr.match(/[A-Z]/)?.index;
        if (renderer.hasElNamespace(domElement) && nsEnd) {
          const ns = attr.substring(0, nsEnd).toLowerCase();
          const namespace = nsMap[ns];
          if (namespace && (ns === XLINK_ATTRIBUTE_NAME || ns === XMLNS_ATTRIBUTE_NAME)) {
            domElement.removeAttributeNS(namespace, attr.substring(nsEnd).toLowerCase());
            return;
          }
        }
        domElement.removeAttribute(attr);
        return;
      }
      if (name === "key") {
        domElement._defussKey = String(value);
        return;
      }
      if (name === REF_ATTRIBUTE_NAME && typeof value !== "function") {
        value.current = domElement;
        domElement._defussRef = value;
        return;
      }
      const parsed = parseEventPropName(name);
      if (parsed && typeof value === "function") {
        const { eventType, capture } = parsed;
        if (eventType === "mount") {
          domElement.$onMount = queueCallback(value);
          return;
        }
        if (eventType === "unmount") {
          domElement.$onUnmount = queueCallback(value);
          return;
        }
        registerDelegatedEvent(
          domElement,
          eventType,
          value,
          { capture }
        );
        return;
      }
      if (name === "className") {
        name = CLASS_ATTRIBUTE_NAME;
      }
      if (name === CLASS_ATTRIBUTE_NAME && Array.isArray(value)) {
        value = value.filter((val) => !!val).join(" ");
      }
      const nsEndIndex = name.match(/[A-Z]/)?.index;
      if (renderer.hasElNamespace(domElement) && nsEndIndex) {
        const ns = name.substring(0, nsEndIndex).toLowerCase();
        const attrName = name.substring(nsEndIndex, name.length).toLowerCase();
        const namespace = nsMap[ns] || null;
        domElement.setAttributeNS(
          namespace,
          ns === XLINK_ATTRIBUTE_NAME || ns === XMLNS_ATTRIBUTE_NAME ? `${ns}:${attrName}` : name,
          String(value)
        );
      } else if (name === "style" && typeof value !== "string") {
        const styleObj = value;
        for (const prop of Object.keys(styleObj)) {
          domElement.style[prop] = String(
            styleObj[prop]
          );
        }
      } else if (typeof value === "boolean") {
        domElement[name] = value;
        if (value) {
          domElement.setAttribute(name, "");
        } else {
          domElement.removeAttribute(name);
        }
      } else if (
        // Controlled input props: use property assignment for live value,
        // AND setAttribute so SSG serialization (w3c-xmlserializer) includes it
        (name === "value" || name === "checked" || name === "selectedIndex") && (domElement.nodeName === "INPUT" || domElement.nodeName === "TEXTAREA" || domElement.nodeName === "SELECT")
      ) {
        domElement[name] = value;
        if (name === "checked") {
          if (value) {
            domElement.setAttribute("checked", "");
          } else {
            domElement.removeAttribute("checked");
          }
        } else if (name === "value") {
          domElement.setAttribute("value", String(value));
        }
      } else {
        domElement.setAttribute(name, String(value));
      }
    },
    setAttributes: (virtualNode, domElement) => {
      const attrNames = Object.keys(virtualNode.attributes ?? {});
      for (let i2 = 0; i2 < attrNames.length; i2++) {
        renderer.setAttribute(
          attrNames[i2],
          virtualNode.attributes[attrNames[i2]],
          domElement
        );
      }
    }
  };
  return renderer;
};
var longestIncreasingRun = (values) => {
  const n = values.length;
  const marked = new Uint8Array(n);
  const tails = new Int32Array(n);
  const previous = new Int32Array(n);
  let length = 0;
  for (let i2 = 0; i2 < n; i2++) {
    const value = values[i2];
    if (value < 0) continue;
    let low = 0;
    let high = length;
    while (low < high) {
      const mid = low + high >> 1;
      if (values[tails[mid]] < value) low = mid + 1;
      else high = mid;
    }
    previous[i2] = low > 0 ? tails[low - 1] : -1;
    tails[low] = i2;
    if (low === length) length++;
  }
  for (let i2 = length > 0 ? tails[length - 1] : -1; i2 >= 0; i2 = previous[i2]) marked[i2] = 1;
  return marked;
};
var areDomNodesEqual = (oldNode, newNode) => {
  if (oldNode === newNode) return true;
  if (oldNode.nodeType !== newNode.nodeType) return false;
  if (oldNode.nodeType === 1) {
    const oldElement = oldNode;
    const newElement = newNode;
    if (oldElement.tagName !== newElement.tagName) return false;
    const oldAttrs = oldElement.attributes;
    const newAttrs = newElement.attributes;
    if (oldAttrs.length !== newAttrs.length) return false;
    for (let i2 = 0; i2 < oldAttrs.length; i2++) {
      const oldAttr = oldAttrs[i2];
      const newAttrValue = newElement.getAttribute(oldAttr.name);
      if (oldAttr.value !== newAttrValue) return false;
    }
  }
  if (oldNode.nodeType === 3 || oldNode.nodeType === 8) {
    if (oldNode.nodeValue !== newNode.nodeValue) return false;
  }
  return true;
};
function isTextLike(value) {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
function isVNode$1(value) {
  return Boolean(
    value && typeof value === "object" && "type" in value
  );
}
function toValidChild(child, lenient = false) {
  if (child == null) return child;
  if (isTextLike(child)) return child;
  if (isVNode$1(child)) return child;
  if (lenient && child && typeof child === "object" && "attributes" in child)
    return child;
  return void 0;
}
function normalizeChildren(input2, lenient = false) {
  const raw = [];
  const pushChild = (child) => {
    if (Array.isArray(child)) {
      child.forEach(pushChild);
      return;
    }
    const valid = toValidChild(child, lenient);
    if (typeof valid === "undefined") return;
    if (isVNode$1(valid) && (valid.type === "fragment" || valid.type === "Fragment")) {
      const nested = Array.isArray(valid.children) ? valid.children : [];
      nested.forEach(pushChild);
      return;
    }
    if (valid === null || typeof valid === "undefined" || typeof valid === "boolean")
      return;
    raw.push(valid);
  };
  pushChild(input2);
  const fused = [];
  let buffer = null;
  const flush = () => {
    if (buffer !== null && buffer.length > 0) fused.push(buffer);
    buffer = null;
  };
  for (const child of raw) {
    if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") {
      buffer = (buffer ?? "") + String(child);
      continue;
    }
    flush();
    fused.push(child);
  }
  flush();
  return fused;
}
function getVNodeMatchKey(child) {
  if (!child || typeof child !== "object") return null;
  const key = child.attributes?.key;
  if (typeof key === "string" || typeof key === "number")
    return `k:${String(key)}`;
  const id = child.attributes?.id;
  if (typeof id === "string" && id.length > 0) return `id:${id}`;
  return null;
}
function describePatchItem(child) {
  if (child && typeof child === "object") {
    return `<${typeof child.type === "string" ? child.type : "component"}>`;
  }
  return "plain text";
}
function getDomMatchKeys(node) {
  if (node.nodeType !== 1) return [];
  const el2 = node;
  const keys2 = [];
  const internalKey = el2._defussKey;
  if (internalKey) keys2.push(`k:${internalKey}`);
  const attrKey = el2.getAttribute("key");
  if (attrKey) keys2.push(`k:${attrKey}`);
  const id = el2.id;
  if (id) keys2.push(`id:${id}`);
  return keys2;
}
function areNodeAndChildMatching(domNode, child) {
  if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") {
    return domNode.nodeType === 3;
  }
  if (isCommentVNode(child)) return domNode.nodeType === 8;
  if (child && typeof child === "object") {
    if (domNode.nodeType !== 1) return false;
    const el2 = domNode;
    const oldTag = el2.tagName.toLowerCase();
    const newTag = typeof child.type === "string" ? child.type.toLowerCase() : "";
    if (!newTag || oldTag !== newTag) return false;
    return true;
  }
  return false;
}
function createDomFromChild(child, globals) {
  const renderer = getRenderer(globals.window.document);
  if (child == null) return void 0;
  if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") {
    return [globals.window.document.createTextNode(String(child))];
  }
  const created = renderer.createElementOrElements(child);
  if (!created) return void 0;
  const nodes = Array.isArray(created) ? created : [created];
  return nodes.filter(Boolean);
}
var declares = (attributes, name) => Object.hasOwn(attributes, name) && attributes[name] !== void 0;
function shouldPreserveFormStateAttribute(el2, attrName, vnode) {
  const tag = el2.tagName.toLowerCase();
  const hasExplicit = declares(vnode.attributes ?? {}, attrName);
  if (hasExplicit) return false;
  if (tag === "input") return attrName === "value" || attrName === "checked";
  if (tag === "textarea") return attrName === "value";
  if (tag === "select") return attrName === "value";
  return false;
}
function patchElementInPlace(el2, vnode, globals, mergeAttributes = false) {
  const renderer = getRenderer(globals.window.document);
  const existingAttrs = mergeAttributes ? [] : Array.from(el2.attributes);
  const nextAttrs = vnode.attributes ?? {};
  for (const attr of existingAttrs) {
    const { name } = attr;
    if (name === "key") continue;
    if (name.startsWith("on")) continue;
    if (name === "class" && (declares(nextAttrs, "class") || declares(nextAttrs, "className"))) {
      continue;
    }
    if (!declares(nextAttrs, name)) {
      if (shouldPreserveFormStateAttribute(el2, name, vnode)) continue;
      el2.removeAttribute(name);
    }
  }
  const preserveDelegatedHandlers = mergeAttributes || Boolean(nextAttrs[FROM_DOM_MARKER]);
  if (!preserveDelegatedHandlers) {
    const registeredKeys = getRegisteredEventKeys(el2);
    const nextEventKeys = /* @__PURE__ */ new Set();
    for (const propName of Object.keys(nextAttrs)) {
      const parsed = parseEventPropName(propName);
      if (parsed && typeof nextAttrs[propName] === "function") {
        const phase2 = parsed.capture ? "capture" : "bubble";
        nextEventKeys.add(`${parsed.eventType}:${phase2}`);
      }
    }
    for (const key of registeredKeys) {
      if (!nextEventKeys.has(key)) {
        const [eventType, phase2] = key.split(":");
        removeDelegatedEventByKey(
          el2,
          eventType,
          phase2
        );
      }
    }
  }
  renderer.setAttributes(vnode, el2);
  handleLifecycleEventsForOnMount(el2);
  const d = vnode.attributes?.dangerouslySetInnerHTML;
  if (d && typeof d === "object" && typeof d.__html === "string") {
    el2.innerHTML = d.__html;
    return;
  }
  const tag = el2.tagName.toLowerCase();
  if (tag === "textarea") {
    const isControlled = Object.hasOwn(nextAttrs, "value");
    const isActive = el2.ownerDocument?.activeElement === el2;
    if (isActive && !isControlled) return;
  }
  if (mergeAttributes && (vnode.children === void 0 || vnode.children.length === 0 && nextAttrs[FROM_DOM_MARKER]))
    return;
  morphDomDirect(el2, vnode.children ?? [], globals);
}
function replaceNode(old, next) {
  if (old.nodeType === 1)
    clearDelegatedEventsDeep(old);
  old.parentNode?.replaceChild(next, old);
}
function morphNode(domNode, child, globals, mergeAttributes = false) {
  if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") {
    const text = String(child);
    if (domNode.nodeType === 3) {
      if (domNode.nodeValue !== text) domNode.nodeValue = text;
      return domNode;
    }
    const next = globals.window.document.createTextNode(text);
    replaceNode(domNode, next);
    return next;
  }
  if (isCommentVNode(child)) {
    const data = child.value ?? "";
    if (domNode.nodeType === 8) {
      if (domNode.nodeValue !== data) domNode.nodeValue = data;
      return domNode;
    }
    const next = globals.window.document.createComment(data);
    replaceNode(domNode, next);
    return next;
  }
  if (child && typeof child === "object") {
    const newType = typeof child.type === "string" ? child.type : null;
    if (!newType) return domNode;
    if (domNode.nodeType !== 1) {
      const created = createDomFromChild(child, globals);
      const first = Array.isArray(created) ? created[0] : created;
      if (!first) return null;
      domNode.parentNode?.replaceChild(first, domNode);
      handleLifecycleEventsForOnMount(first);
      return first;
    }
    const el2 = domNode;
    const oldTag = el2.tagName.toLowerCase();
    const newTag = newType.toLowerCase();
    if (oldTag !== newTag) {
      const created = createDomFromChild(child, globals);
      const first = Array.isArray(created) ? created[0] : created;
      if (!first) return null;
      replaceNode(el2, first);
      handleLifecycleEventsForOnMount(first);
      return first;
    }
    patchElementInPlace(el2, child, globals, mergeAttributes);
    return el2;
  }
  if (domNode.nodeType === 1)
    clearDelegatedEventsDeep(domNode);
  domNode.parentNode?.removeChild(domNode);
  return null;
}
var renderingNodes = /* @__PURE__ */ new WeakSet();
var pendingMorphs = /* @__PURE__ */ new Map();
var resolveGlobals = (el2, globals) => {
  if (globals) return globals;
  const win = el2?.ownerDocument?.defaultView ?? globalThis;
  return { window: win };
};
function isAncestorRendering(el2) {
  let current = el2.parentElement;
  while (current) {
    if (renderingNodes.has(current)) return true;
    current = current.parentElement;
  }
  return false;
}
function flushPendingMorphs() {
  if (pendingMorphs.size === 0) return;
  const snapshot = [...pendingMorphs.entries()];
  pendingMorphs.clear();
  for (const [el2, { vdom, globals, mode }] of snapshot) {
    if (!el2.isConnected) continue;
    updateDomWithVdom(el2, vdom, globals, mode);
  }
}
function updateDomWithVdom(parentElement, newVDOM, globals, mode = "replace") {
  const resolvedGlobals = resolveGlobals(parentElement, globals);
  if (renderingNodes.has(parentElement) || isAncestorRendering(parentElement)) {
    pendingMorphs.set(parentElement, {
      vdom: newVDOM,
      globals: resolvedGlobals,
      mode
    });
    return;
  }
  renderingNodes.add(parentElement);
  try {
    morphDomDirect(parentElement, newVDOM, resolvedGlobals, mode);
  } finally {
    renderingNodes.delete(parentElement);
  }
  flushPendingMorphs();
}
function morphDiff(targetRoot, patchItems, globals) {
  const keyedPool = /* @__PURE__ */ new Map();
  for (const node of Array.from(targetRoot.childNodes)) {
    for (const k of getDomMatchKeys(node)) {
      if (!keyedPool.has(k)) keyedPool.set(k, node);
    }
  }
  for (const item of patchItems) {
    if (typeof item === "string" && item.trim() === "") continue;
    if (isCommentVNode(item)) continue;
    const key = getVNodeMatchKey(item);
    if (!key) {
      throw new Error(
        `morph diff: patch items must be elements with a key or id attribute (got ${describePatchItem(item)})`
      );
    }
    const match = keyedPool.get(key);
    if (match) {
      const patchItem = item && typeof item === "object" && !item.type ? { ...item, type: match.tagName.toLowerCase() } : item;
      morphNode(match, patchItem, globals, true);
      continue;
    }
    if (!item?.type) {
      throw new Error(
        `morph diff: new (unmatched) patch items must declare a tag (type), got key/id "${key}"`
      );
    }
    const created = createDomFromChild(item, globals) ?? [];
    for (const node of created) {
      targetRoot.appendChild(node);
      handleLifecycleEventsForOnMount(node);
    }
  }
}
function moveNode(parent, node, anchor) {
  if (typeof parent.moveBefore === "function") {
    try {
      parent.moveBefore(node, anchor);
      return;
    } catch {
    }
  }
  const doc = node.ownerDocument;
  const active = doc?.activeElement;
  const holdsFocus = !!active && active !== doc.body && node.contains(active);
  let selection;
  if (holdsFocus) {
    try {
      if (active.selectionStart !== null && active.selectionStart !== void 0) {
        selection = [active.selectionStart, active.selectionEnd ?? active.selectionStart, active.selectionDirection ?? "none"];
      }
    } catch {
      selection = void 0;
    }
  }
  parent.insertBefore(node, anchor);
  if (holdsFocus && active.isConnected && doc.activeElement !== active) {
    active.focus({ preventScroll: true });
    if (selection) active.setSelectionRange(...selection);
  }
}
function patchByPosition(targetRoot, nextChildren, globals) {
  const live2 = targetRoot.childNodes;
  if (live2.length !== nextChildren.length) return false;
  for (let c = 0; c < nextChildren.length; c++) {
    const node = live2[c];
    const child = nextChildren[c];
    if (getVNodeMatchKey(child) !== null || !areNodeAndChildMatching(node, child)) return false;
    if (node.nodeType === 1 && getDomMatchKeys(node).length > 0) return false;
  }
  for (let c = 0; c < nextChildren.length; c++) morphNode(live2[c], nextChildren[c], globals);
  return true;
}
function morphDomDirect(parentElement, newVDOM, globals, mode = "replace") {
  const el2 = parentElement;
  const isCustomElement = el2.tagName.includes("-");
  const targetRoot = templateContent(parentElement) ?? (el2.shadowRoot && !isCustomElement ? el2.shadowRoot : parentElement);
  const nextChildren = normalizeChildren(newVDOM, mode === "diff");
  if (mode === "diff") {
    morphDiff(targetRoot, nextChildren, globals);
    return;
  }
  if (patchByPosition(targetRoot, nextChildren, globals)) return;
  const existing = Array.from(targetRoot.childNodes);
  const keyedPool = /* @__PURE__ */ new Map();
  const nodeKeys = [];
  const unkeyedPool = [];
  for (let i2 = 0; i2 < existing.length; i2++) {
    const keys2 = getDomMatchKeys(existing[i2]);
    if (keys2.length > 0) {
      nodeKeys[i2] = keys2;
      let addedToKeyedPool = false;
      for (const k of keys2) {
        if (!keyedPool.has(k)) {
          keyedPool.set(k, i2);
          addedToKeyedPool = true;
        }
      }
      if (!addedToKeyedPool) {
        unkeyedPool.push(i2);
      }
    } else {
      unkeyedPool.push(i2);
    }
  }
  const consumeKeyedNode = (i2) => {
    for (const k of nodeKeys[i2] ?? []) {
      if (keyedPool.get(k) === i2) keyedPool.delete(k);
    }
  };
  const takeUnkeyedMatch = (child) => {
    for (let j = 0; j < unkeyedPool.length; j++) {
      const i2 = unkeyedPool[j];
      if (areNodeAndChildMatching(existing[i2], child)) {
        unkeyedPool.splice(j, 1);
        return i2;
      }
    }
    return -1;
  };
  const count = nextChildren.length;
  const matched = new Int32Array(count);
  let inOrder = true;
  let previous = -1;
  for (let c = 0; c < count; c++) {
    const child = nextChildren[c];
    const key = getVNodeMatchKey(child);
    let i2 = -1;
    if (key) {
      const hit = keyedPool.get(key);
      if (hit !== void 0) {
        i2 = hit;
        consumeKeyedNode(hit);
      }
    } else {
      i2 = takeUnkeyedMatch(child);
    }
    matched[c] = i2;
    if (i2 >= 0) {
      if (i2 < previous) inOrder = false;
      previous = i2;
    }
  }
  const stays = inOrder ? null : longestIncreasingRun(matched);
  const staying = (c) => matched[c] >= 0 && (stays === null || stays[c] === 1);
  let anchorAt = 0;
  while (anchorAt < count && !staying(anchorAt)) anchorAt++;
  for (let c = 0; c < count; c++) {
    if (anchorAt <= c) {
      anchorAt = c + 1;
      while (anchorAt < count && !staying(anchorAt)) anchorAt++;
    }
    const anchor = anchorAt < count ? existing[matched[anchorAt]] : null;
    const child = nextChildren[c];
    if (matched[c] >= 0) {
      const match = existing[matched[c]];
      if (!staying(c)) moveNode(targetRoot, match, anchor);
      morphNode(match, child, globals);
      continue;
    }
    const created = createDomFromChild(child, globals);
    if (!created || Array.isArray(created) && created.length === 0) continue;
    const nodes = Array.isArray(created) ? created : [created];
    for (const node of nodes) {
      targetRoot.insertBefore(node, anchor);
      handleLifecycleEventsForOnMount(node);
    }
  }
  const remaining = /* @__PURE__ */ new Set();
  for (const i2 of unkeyedPool) remaining.add(existing[i2]);
  for (const i2 of keyedPool.values()) remaining.add(existing[i2]);
  for (const node of remaining) {
    if (node.parentNode === targetRoot) {
      if (node.nodeType === 1) {
        clearDelegatedEventsDeep(node);
      }
      targetRoot.removeChild(node);
    }
  }
}
function replaceDomWithVdom(parentElement, newVDOM, globals) {
  const resolvedGlobals = resolveGlobals(parentElement, globals);
  while (parentElement.firstChild) {
    const child = parentElement.firstChild;
    if (child.nodeType === 1)
      clearDelegatedEventsDeep(child);
    parentElement.removeChild(child);
  }
  const renderer = getRenderer(resolvedGlobals.window.document);
  const newDom = renderer.createElementOrElements(
    newVDOM
  );
  if (Array.isArray(newDom)) {
    for (const node of newDom) {
      if (node) {
        parentElement.appendChild(node);
        handleLifecycleEventsForOnMount(node);
      }
    }
  } else if (newDom) {
    parentElement.appendChild(newDom);
    handleLifecycleEventsForOnMount(newDom);
  }
}
var injectShakeKeyframes = (doc) => {
  if (!doc) return;
  if (!doc.getElementById("defuss-shake")) {
    const style = doc.createElement("style");
    style.id = "defuss-shake";
    style.textContent = "@keyframes shake{0%,100%{transform:translate3d(0,0,0)}10%,30%,50%,70%,90%{transform:translate3d(-10px,0,0)}20%,40%,60%,80%{transform:translate3d(10px,0,0)}}";
    doc.head.appendChild(style);
  }
};
var getTransitionStyles = (type, duration, easing = "ease-in-out") => {
  const t = `transform ${duration}ms ${easing}, opacity ${duration}ms ${easing}`;
  const styles = {
    fade: {
      enter: { opacity: "0", transition: t, transform: "translate3d(0,0,0)" },
      enterActive: { opacity: "1" },
      exit: { opacity: "1", transition: t, transform: "translate3d(0,0,0)" },
      exitActive: { opacity: "0" }
    },
    "slide-left": {
      enter: {
        transform: "translate3d(100%,0,0)",
        opacity: "0.5",
        transition: t
      },
      enterActive: { transform: "translate3d(0,0,0)", opacity: "1" },
      exit: { transform: "translate3d(0,0,0)", opacity: "1", transition: t },
      exitActive: { transform: "translate3d(-100%,0,0)", opacity: "0.5" }
    },
    "slide-right": {
      enter: {
        transform: "translate3d(-100%,0,0)",
        opacity: "0.5",
        transition: t
      },
      enterActive: { transform: "translate3d(0,0,0)", opacity: "1" },
      exit: { transform: "translate3d(0,0,0)", opacity: "1", transition: t },
      exitActive: { transform: "translate3d(100%,0,0)", opacity: "0.5" }
    },
    shake: (() => {
      injectShakeKeyframes(
        typeof document !== "undefined" ? document : void 0
      );
      return {
        enter: {
          transform: "translate3d(0,0,0)",
          opacity: "1",
          transition: "none"
        },
        enterActive: {
          transform: "translate3d(0,0,0)",
          opacity: "1",
          animation: `shake ${duration}ms cubic-bezier(0.36,0.07,0.19,0.97)`
        },
        exit: {
          transform: "translate3d(0,0,0)",
          opacity: "1",
          transition: "none"
        },
        exitActive: {
          transform: "translate3d(0,0,0)",
          opacity: "1",
          animation: `shake ${duration}ms cubic-bezier(0.36,0.07,0.19,0.97)`
        }
      };
    })()
  };
  return styles[type] || { enter: {}, enterActive: {}, exit: {}, exitActive: {} };
};
var applyStyles = (el2, styles) => Object.entries(styles).forEach(
  ([k, v]) => el2.style.setProperty(k, String(v))
);
var DEFAULT_TRANSITION_CONFIG = {
  type: "fade",
  duration: 300,
  easing: "ease-in-out",
  delay: 0,
  target: "parent"
};
var wait = (ms) => new Promise((r) => setTimeout(r, ms));
var performCrossfade = async (element, updateCallback, duration, easing) => {
  const originalStyle = element.style.cssText;
  const snapshot = element.cloneNode(true);
  const doc = element.ownerDocument;
  try {
    const rect = element.getBoundingClientRect();
    const top = rect.top + (doc.defaultView?.scrollY ?? 0);
    const left = rect.left + (doc.defaultView?.scrollX ?? 0);
    snapshot.style.cssText = `position:absolute;top:${top}px;left:${left}px;width:${rect.width}px;height:${rect.height}px;opacity:1;transition:opacity ${duration}ms ${easing};z-index:1000;`;
    element.style.opacity = "0";
    element.style.transition = `opacity ${duration}ms ${easing}`;
    doc.body.appendChild(snapshot);
    await updateCallback();
    void element.offsetHeight;
    snapshot.style.opacity = "0";
    element.style.opacity = "1";
    await wait(duration);
    doc.body.removeChild(snapshot);
  } catch (error) {
    if (snapshot.parentElement) doc.body.removeChild(snapshot);
    throw error;
  } finally {
    element.style.cssText = originalStyle;
  }
};
var performTransition = async (element, updateCallback, config = {}) => {
  const {
    type = "fade",
    duration = 300,
    easing = "ease-in-out",
    delay: delay2 = 0
  } = { ...DEFAULT_TRANSITION_CONFIG, ...config };
  if (type === "none") {
    await updateCallback();
    return;
  }
  if (delay2 > 0) await wait(delay2);
  if (type === "fade") {
    await performCrossfade(element, updateCallback, duration, easing);
    return;
  }
  const styles = config.styles || getTransitionStyles(type, duration, easing);
  const originalTransition = element.style.transition;
  const originalAnimation = element.style.animation;
  try {
    if (type === "shake") {
      element.style.animation = "none";
      void element.offsetHeight;
    }
    applyStyles(element, styles.exit);
    void element.offsetHeight;
    applyStyles(element, styles.exitActive);
    await wait(duration);
    await updateCallback();
    applyStyles(element, styles.enter);
    void element.offsetHeight;
    applyStyles(element, styles.enterActive);
    await wait(duration);
    element.style.transition = originalTransition;
    element.style.animation = originalAnimation;
  } catch (error) {
    element.style.transition = originalTransition;
    element.style.animation = originalAnimation;
    throw error;
  }
};
var inflightTransitions = /* @__PURE__ */ new WeakMap();
var morph = (el2, newContent, options = {}) => {
  const globals = resolveGlobals(el2);
  const win = globals.window;
  const mode = options.diff ? "diff" : "replace";
  const apply = (content) => updateDomWithVdom(
    el2,
    typeof content === "string" ? htmlStringToVNodes(content, win.DOMParser) : content,
    globals,
    mode
  );
  const transition = options.transition;
  if (transition && transition.type !== "none") {
    const config = { ...DEFAULT_TRANSITION_CONFIG, ...transition };
    const transitionTarget = config.target === "self" ? el2 : el2.parentElement;
    if (!transitionTarget) {
      apply(newContent);
      return Promise.resolve();
    }
    const slot2 = { content: newContent };
    inflightTransitions.set(el2, slot2);
    return performTransition(
      transitionTarget,
      // apply the latest requested content — but only if this transition
      // still owns the slot; when a newer transition has taken it over (or
      // already completed and cleaned it up), this deferred update is stale
      // and must not clobber the newer content
      async () => {
        if (inflightTransitions.get(el2) === slot2) apply(slot2.content);
      },
      config
    ).finally(() => {
      if (inflightTransitions.get(el2) === slot2) inflightTransitions.delete(el2);
    });
  }
  const slot = inflightTransitions.get(el2);
  if (slot) slot.content = newContent;
  apply(newContent);
};
var toChildren$1 = (children) => children === void 0 ? [] : Array.isArray(children) ? children.flat(Infinity) : [children];
var isVNode = (value) => typeof value === "object" && value !== null && !Array.isArray(value) && "type" in value;
var Fragment = (props) => toChildren$1(props?.children);
function jsx(type, props, key) {
  const { children, ...attributes } = props ?? {};
  const resolvedKey = key ?? attributes.key;
  if (resolvedKey !== void 0) attributes.key = resolvedKey;
  if (typeof type === "function") {
    const result = type(children === void 0 ? attributes : { ...attributes, children });
    return resolvedKey !== void 0 && isVNode(result) && result.attributes?.key === void 0 ? { ...result, attributes: { ...result.attributes, key: resolvedKey } } : result;
  }
  return { type, attributes, children: toChildren$1(children) };
}
var jsxs = jsx;
var jsxDEV = (type, props, key) => jsx(type, props, key);
function h(type, props, ...children) {
  return jsx(type, children.length === 0 ? props : { ...props, children: children.length === 1 ? children[0] : children });
}
var createRef = (state2) => ({
  current: null,
  state: state2
});
var isRef = (value) => typeof value === "object" && value !== null && "current" in value;
var isElement = (value) => typeof value === "object" && value !== null && value.nodeType === 1;
var toStores = (store, caller) => {
  const stores = Array.isArray(store) ? store : [store];
  stores.forEach((candidate, index) => {
    if (typeof candidate?.subscribe !== "function") {
      throw new TypeError(`${caller}: store${Array.isArray(store) ? ` ${index}` : ""} has no subscribe() method`);
    }
  });
  return stores;
};
var listen = (stores, update) => {
  const unsubscribes = stores.map((store) => {
    const result = store.subscribe(() => update());
    if (typeof result === "function") return result;
    return () => result?.unsubscribe?.();
  });
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
};
var resolveTarget = (target) => {
  if (isElement(target)) return () => [target];
  if (isRef(target)) {
    if (!isElement(target.current)) {
      throw new TypeError(
        "reactive: the ref has no element yet; call reactive() after the element is rendered (in onMount or later)"
      );
    }
    return () => isElement(target.current) ? [target.current] : [];
  }
  if (target && typeof target.length === "number") {
    const elements2 = Array.from(target).filter(isElement);
    return () => elements2;
  }
  throw new TypeError("reactive: the target must be an element, a ref or a list of elements");
};
function reactive(config, target) {
  const stores = toStores(config?.store, "reactive");
  if (typeof config.render !== "function") throw new TypeError("reactive: config.render must be a function");
  const elements2 = resolveTarget(target);
  if (config.signal?.aborted || elements2().length === 0) return () => {
  };
  const update = () => {
    for (const el2 of elements2()) morph(el2, config.render());
  };
  update();
  const unsubscribe = listen(stores, update);
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    config.signal?.removeEventListener("abort", dispose);
    config.cleanup?.();
  };
  config.signal?.addEventListener("abort", dispose, { once: true });
  return dispose;
}
var mounted = /* @__PURE__ */ new WeakMap();
var toChildren = (content) => {
  if (typeof content === "string") {
    if (!/[<&]/.test(content)) return content === "" ? [] : [content];
    const Parser = globalThis.DOMParser;
    if (!Parser) {
      throw new TypeError("Reactive: rendering an HTML string needs a global DOMParser; return JSX/VNodes, or call reactive()");
    }
    return htmlStringToVNodes(content, Parser);
  }
  return Array.isArray(content) ? content.flat(Infinity) : [content];
};
function Reactive(props) {
  const { store, render, cleanup, tag = "div", onMount, onUnmount, children: _children, ...attributes } = props;
  const stores = toStores(store, "Reactive");
  if (typeof render !== "function") throw new TypeError("Reactive: the render prop must be a function");
  return {
    type: tag,
    attributes: {
      ...attributes,
      // morph runs onMount in a microtask after inserting the wrapper, and again after every patch of it by a
      // parent re-render: the subscription moves to this render's stores and render function, and one render here
      // picks up a store change made between the render that built the wrapper and this callback. VERIFIED:
      // reactive.test.ts ("picks up a store change made before its mount callback ran", "keeps one subscription")
      onMount: (el2) => {
        mounted.get(el2)?.unsubscribe();
        mounted.set(el2, { unsubscribe: listen(stores, () => morph(el2, render())), cleanup });
        morph(el2, render());
        if (typeof onMount === "function") onMount(el2);
      },
      onUnmount: (el2) => {
        const entry = mounted.get(el2);
        mounted.delete(el2);
        entry?.unsubscribe();
        entry?.cleanup?.();
        if (typeof onUnmount === "function") onUnmount(el2);
      }
    },
    children: toChildren(render())
  };
}
var installReactive = (df$2) => {
  const fn = df$2?.fn;
  if (typeof fn !== "object" || fn === null) {
    throw new TypeError("installReactive: expected defuss-query's df$ (a df$ with a df$.fn prototype)");
  }
  Object.defineProperty(fn, "reactive", {
    configurable: true,
    writable: true,
    value: function(config) {
      reactive(config, this);
      return this;
    }
  });
  return df$2;
};

// node_modules/defuss-query/dist/dom.js
var isNode = (value) => !!value && typeof value === "object" && typeof value.nodeType === "number";
var isElement2 = (value) => isNode(value) && value.nodeType === 1;
var isTarget = (value) => !!value && typeof value.addEventListener === "function";
var documentOf = (value) => {
  const doc = value?.document ?? (isNode(value) ? value.nodeType === 9 ? value : value.ownerDocument : void 0) ?? globalThis.document;
  if (!doc)
    throw new Error("defuss-query: a DOM document or explicit context is required");
  return doc;
};
var elements = (items) => Array.from(items).filter(isElement2);
var tokens = (input2) => (typeof input2 === "string" ? input2 : input2.join(" ")).split(/\s+/).filter(Boolean);
var rootOf = (el2) => !el2.localName.includes("-") && el2.shadowRoot ? el2.shadowRoot : el2;
function createDomAdapter(api) {
  const requireMorph = () => {
    if (typeof api.morph !== "function" || typeof api.getRenderer !== "function")
      throw new Error("defuss-query: load defuss-morph before creating or mutating DOM");
  };
  function parse(html, context) {
    requireMorph();
    const doc = documentOf(context);
    const Parser = doc.defaultView?.DOMParser;
    if (!Parser)
      throw new Error("defuss-query: context document has no DOMParser");
    const tag = /^\s*(?:<!--[\s\S]*?-->\s*)*<([a-z][\w:-]*)/i.exec(html)?.[1].toLowerCase();
    const wrappers = {
      tr: ["table", "tbody"],
      td: ["table", "tbody", "tr"],
      th: ["table", "tbody", "tr"],
      tbody: ["table"],
      thead: ["table"],
      tfoot: ["table"],
      caption: ["table"],
      colgroup: ["table"],
      col: ["table", "colgroup"],
      option: ["select"],
      optgroup: ["select"]
    };
    const tags = wrappers[tag ?? ""] ?? [];
    let input2 = html;
    for (let i2 = tags.length - 1; i2 >= 0; i2--)
      input2 = `<${tags[i2]}>${input2}</${tags[i2]}>`;
    let result = api.htmlStringToVNodes(`<body>${input2}</body>`, Parser);
    for (const wrapper of tags) {
      const node = result.find((item) => !!item && typeof item === "object" && item.type === wrapper);
      result = node?.children ?? [];
    }
    return result;
  }
  function render(content, context, clone = false) {
    requireMorph();
    if (isNode(content)) {
      if (content.nodeType === 11)
        return Array.from(content.childNodes).flatMap((node) => render(node, context, clone));
      return [clone ? content.cloneNode(true) : content];
    }
    if (typeof content === "string")
      return parse(content, context).flatMap((item) => renderValue(item, context));
    if (content && typeof content === "object" && !("type" in content) && (Symbol.iterator in content || "length" in content)) {
      return Array.from(content).flatMap((item) => render(item, context, clone));
    }
    return renderValue(content, context);
  }
  function renderValue(content, context) {
    if (content == null || typeof content === "boolean")
      return [];
    if (Array.isArray(content))
      return content.flatMap((item) => renderValue(item, context));
    const renderer = api.getRenderer(documentOf(context));
    if (typeof content === "string" || typeof content === "number")
      return [renderer.createTextNode(String(content))];
    const vnode = content;
    if (vnode.type === "fragment" || vnode.type === "Fragment")
      return renderValue(vnode.children ?? [], context);
    if (typeof vnode.type !== "string")
      throw new TypeError("defuss-query: expected an intrinsic VNode with a string type");
    if (isElement2(context) && context.namespaceURI === "http://www.w3.org/2000/svg" && vnode.type !== "svg") {
      const holder = renderer.createElement({ type: "svg" });
      return [renderer.createElement(vnode, holder)];
    }
    return [renderer.createElement(vnode)];
  }
  function remove(node) {
    requireMorph();
    if (isElement2(node))
      api.clearDelegatedEventsDeep(node);
    node.parentNode?.removeChild(node);
  }
  function insert(target, content, position = "beforeend", clone = false) {
    requireMorph();
    const inside = position === "afterbegin" || position === "beforeend";
    const parent = inside ? isElement2(target) ? rootOf(target) : target : target.parentNode;
    if (!parent)
      return [];
    const anchor = position === "afterbegin" ? parent.firstChild : position === "beforebegin" ? target : position === "afterend" ? target.nextSibling : null;
    const created = render(content, isElement2(parent) || parent.nodeType === 11 ? parent : documentOf(parent), clone);
    for (const node of created)
      if (node === parent || node.contains(parent))
        throw new DOMException("Cannot insert an ancestor into its descendant", "HierarchyRequestError");
    for (const node of created) {
      parent.insertBefore(node, anchor);
      if (isElement2(node))
        api.handleLifecycleEventsForOnMount(node);
    }
    return created;
  }
  function replace(target, content, clone = false) {
    if (!target.parentNode)
      return [];
    const nodes = render(content, target.parentNode, clone);
    if (nodes.includes(target)) {
      if (nodes.length === 1)
        return nodes;
      throw new TypeError("defuss-query: replacement containing its target must contain only that target");
    }
    const inserted = insert(target, nodes, "beforebegin");
    remove(target);
    return inserted;
  }
  function morph2(target, content, options) {
    requireMorph();
    const snapshot = (item) => isNode(item) ? item.nodeType === 11 ? Array.from(item.childNodes, (child) => api.domNodeToVNode(child)) : api.domNodeToVNode(item) : Array.isArray(item) ? item.map(snapshot) : item;
    return api.morph(target, typeof content === "string" ? parse(content, target) : snapshot(content), options);
  }
  function text(target, value) {
    requireMorph();
    if (isElement2(target))
      morph2(target, [value]);
    else if (target.nodeType === 3 || target.nodeType === 4)
      target.nodeValue = value;
  }
  return { create: render, insert, replace, remove, morph: morph2, text };
}

// node_modules/defuss-query/dist/query.js
var _a;
var QUERY_VERSION = "0.2.1";
var brand = /* @__PURE__ */ Symbol.for("defuss-query.factory");
var nativeListeners = /* @__PURE__ */ new WeakMap();
var detachListeners = (target, names, handler) => {
  const entries = nativeListeners.get(target);
  if (!entries)
    return;
  const kept = entries.filter((entry) => {
    const match = (!names || names.includes(entry.type)) && (!handler || entry.handler === handler);
    if (match)
      target.removeEventListener(entry.type, entry.handler, entry.capture);
    return !match;
  });
  if (kept.length)
    nativeListeners.set(target, kept);
  else
    nativeListeners.delete(target);
};
var clearListeners = (target) => detachListeners(target);
var styleName = (name) => name.startsWith("--") ? name : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
var propRecord = (target) => target;
var DfQuery = class extends Array {
  // Plain Array as species: map/slice/flat would otherwise call this
  // constructor with Array's numeric length argument and break. Only the
  // explicit query methods below produce new DfQuery selections.
  static get [Symbol.species]() {
    return Array;
  }
  #runtime;
  constructor(runtime, items = []) {
    super();
    this.#runtime = runtime;
    for (const item of new Set(Array.from(items)))
      this.push(item);
  }
  #wrap(items) {
    return new _a(this.#runtime, items);
  }
  /** New selection from per-element traversal, dropping non-elements. */
  #walk(fn) {
    return this.#wrap(elements(this).flatMap((el2) => Array.from(fn(el2)).filter(isElement2)));
  }
  /** First element of the selection, undefined when empty or non-element. */
  #first() {
    return isElement2(this[0]) ? this[0] : void 0;
  }
  get(index) {
    return index === void 0 ? Array.from(this) : this.at(index);
  }
  /** Copy of the selection as a plain array. */
  toArray() {
    return Array.from(this);
  }
  /** Selection containing only the item at `index` (negative from end). */
  eq(index) {
    const item = this.at(index);
    return this.#wrap(item === void 0 ? [] : [item]);
  }
  /** Selection containing only the first item. */
  first() {
    return this.eq(0);
  }
  /** Selection containing only the last item. */
  last() {
    return this.eq(-1);
  }
  /** Iterate with `this` bound to the item; `false` breaks early. */
  each(callback) {
    for (let i2 = 0; i2 < this.length; i2++)
      if (callback.call(this[i2], i2, this[i2]) === false)
        break;
    return this;
  }
  find(input2, thisArg) {
    if (typeof input2 === "function")
      return super.find(input2, thisArg);
    return this.#wrap(Array.from(this).flatMap((target) => "querySelectorAll" in target ? Array.from(target.querySelectorAll(input2)) : []));
  }
  filter(input2, thisArg) {
    return this.#wrap(super.filter(typeof input2 === "string" ? (value) => isElement2(value) && value.matches(input2) : input2, thisArg));
  }
  /** True when any element in the selection matches the selector. */
  is(selector) {
    return this.some((el2) => isElement2(el2) && el2.matches(selector));
  }
  /** Unique parent elements of the selection. */
  parent() {
    return this.#walk((el2) => [el2.parentElement]);
  }
  /** Direct child elements, optionally narrowed by selector. */
  children(selector) {
    const result = this.#wrap(Array.from(this).flatMap((el2) => "children" in el2 ? Array.from(el2.children) : []));
    return selector === void 0 ? result : result.filter(selector);
  }
  /** Nearest ancestor-or-self matching the selector, per element. */
  closest(selector) {
    return this.#walk((el2) => [el2.closest(selector)]);
  }
  /** Next element siblings. */
  next() {
    return this.#walk((el2) => [el2.nextElementSibling]);
  }
  /** Previous element siblings. */
  prev() {
    return this.#walk((el2) => [el2.previousElementSibling]);
  }
  attr(name, value) {
    if (arguments.length === 1)
      return this.#first()?.getAttribute(name);
    for (const el2 of elements(this))
      if (value === null)
        el2.removeAttribute(name);
      else
        el2.setAttribute(name, String(value));
    return this;
  }
  prop(name, value) {
    if (arguments.length === 1)
      return this[0] ? propRecord(this[0])[name] : void 0;
    if (["innerHTML", "outerHTML", "textContent", "innerText"].includes(name))
      throw new TypeError("defuss-query: use html(), text(), or replaceWith() for structural writes");
    for (const el2 of this)
      propRecord(el2)[name] = value;
    return this;
  }
  data(name, value) {
    const first = this.#first();
    if (arguments.length === 1)
      return first?.dataset && Object.hasOwn(first.dataset, name) ? first.dataset[name] : void 0;
    for (const el2 of elements(this)) {
      if (el2.dataset) {
        if (value === null)
          delete el2.dataset[name];
        else
          el2.dataset[name] = String(value);
      }
    }
    return this;
  }
  css(name, value) {
    if (typeof name === "string" && arguments.length === 1) {
      const el2 = this.#first();
      return el2 ? el2.ownerDocument.defaultView?.getComputedStyle(el2).getPropertyValue(styleName(name)) : void 0;
    }
    const entries = typeof name === "string" ? [[name, value]] : Object.entries(name);
    for (const el2 of elements(this))
      for (const [key, val] of entries) {
        if (el2.style) {
          if (val === null)
            el2.style.removeProperty(styleName(key));
          else
            el2.style.setProperty(styleName(key), String(val));
        }
      }
    return this;
  }
  /** Add class tokens to every element. */
  addClass(names) {
    const list = tokens(names);
    for (const el2 of elements(this))
      el2.classList.add(...list);
    return this;
  }
  /** Remove class tokens; no argument clears the whole class attribute. */
  removeClass(names) {
    const list = names === void 0 ? void 0 : tokens(names);
    for (const el2 of elements(this))
      if (list)
        el2.classList.remove(...list);
      else
        el2.removeAttribute("class");
    return this;
  }
  /** Toggle class tokens, optionally forced on or off. */
  toggleClass(names, force) {
    const list = tokens(names);
    for (const el2 of elements(this))
      for (const name of list)
        if (force === void 0)
          el2.classList.toggle(name);
        else
          el2.classList.toggle(name, force);
    return this;
  }
  /** True when any element carries the class. */
  hasClass(name) {
    return elements(this).some((el2) => el2.classList.contains(name));
  }
  val(value) {
    const controls = elements(this).filter((el2) => "value" in el2);
    if (arguments.length === 0) {
      const el2 = controls[0];
      return el2?.localName === "select" && el2.multiple ? Array.from(el2.selectedOptions, (option) => option.value) : el2?.value;
    }
    for (const el2 of controls) {
      if (el2.localName === "select" && el2.multiple) {
        const values = new Set(Array.isArray(value) ? value : value == null ? [] : [String(value)]);
        for (const option of el2.options)
          option.selected = values.has(option.value);
      } else if (el2.localName === "input" && ["checkbox", "radio"].includes(el2.type) && Array.isArray(value)) {
        el2.checked = value.includes(el2.value);
      } else
        el2.value = Array.isArray(value) ? value[0] ?? "" : value == null ? "" : String(value);
    }
    return this;
  }
  /**
   * FormData for a selection that is exactly one form element. Uses the
   * form's own realm constructor so cross-realm forms stay valid; an
   * optional submitter contributes its name/value.
   */
  form(submitter) {
    if (this.length !== 1 || !isElement2(this[0]) || this[0].localName !== "form")
      throw new TypeError("defuss-query: form() requires exactly one form element");
    const form = this[0];
    const Ctor = form.ownerDocument.defaultView?.FormData;
    if (!Ctor)
      throw new Error("defuss-query: form document has no FormData");
    return new Ctor(form, submitter);
  }
  /** URL-encoded string of the form's string-valued entries. */
  serialize(submitter) {
    const params = new URLSearchParams();
    for (const [name, value] of this.form(submitter))
      if (typeof value === "string")
        params.append(name, value);
    return params.toString();
  }
  morph(content, options) {
    if (options?.transition !== void 0)
      return Promise.all(elements(this).map(async (el2) => {
        await this.#runtime.dom.morph(el2, content, options);
      })).then(() => this);
    for (const el2 of elements(this))
      this.#runtime.dom.morph(el2, content, options);
    return this;
  }
  html(content, options) {
    if (arguments.length === 0) {
      const el2 = this.#first();
      return el2 ? rootOf(el2).innerHTML : void 0;
    }
    return this.morph(content, options);
  }
  text(value) {
    if (arguments.length === 0)
      return Array.from(this, (el2) => isNode(el2) ? (isElement2(el2) ? rootOf(el2) : el2).textContent ?? "" : "").join("");
    for (const node of this)
      if (isNode(node))
        this.#runtime.dom.text(node, value == null ? "" : String(value));
    return this;
  }
  /** Remove every child by morphing in an empty list. */
  empty() {
    return this.morph([]);
  }
  /**
   * Shared write path for append/prepend/before/after/replaceWith. Live
   * node lists and fragments are snapshotted before the first write, which
   * would otherwise consume or move them mid-loop.
   */
  #insert(content, position, replace = false) {
    const input2 = isNode(content) && content.nodeType === 11 ? Array.from(content.childNodes) : content && typeof content === "object" && !isNode(content) && !("type" in content) && (Symbol.iterator in content || "length" in content) ? Array.from(content) : content;
    const targets = Array.from(this).filter((item) => isNode(item)).filter((node) => position === "afterbegin" || position === "beforeend" ? node.nodeType === 1 || node.nodeType === 11 : !!node.parentNode);
    return targets.flatMap((node, index) => replace ? this.#runtime.dom.replace(node, input2, index !== targets.length - 1) : this.#runtime.dom.insert(node, input2, position, index !== targets.length - 1));
  }
  /** Insert content as the last child of every target. */
  append(content) {
    this.#insert(content, "beforeend");
    return this;
  }
  /** Insert content as the first child of every target. */
  prepend(content) {
    this.#insert(content, "afterbegin");
    return this;
  }
  /** Insert content before every target. */
  before(content) {
    this.#insert(content, "beforebegin");
    return this;
  }
  /** Insert content after every target. */
  after(content) {
    this.#insert(content, "afterend");
    return this;
  }
  /** Replace every target with the content. */
  replaceWith(content) {
    this.#insert(content, "beforebegin", true);
    return this;
  }
  /** Insert this selection into target(s); selects the inserted nodes. */
  appendTo(target) {
    const selection = typeof target === "string" ? this.#runtime.api(target, documentOf(this[0])) : this.#runtime.api(target);
    return this.#wrap(selection.#insert(this, "beforeend"));
  }
  /**
   * Detach every node. Elements first run morph's cleanup, which removes
   * their morph-registered and on() listeners.
   */
  remove() {
    for (const node of Array.from(this).filter((item) => isNode(item)))
      this.#runtime.dom.remove(node);
    return this;
  }
  on(type, handler, options = {}) {
    if (typeof handler !== "function")
      throw new TypeError("defuss-query: on() requires a function");
    if (typeof options === "object" && Object.keys(options).some((key) => key !== "capture"))
      throw new TypeError("defuss-query: on() supports capture only; use native addEventListener for other options");
    const capture = typeof options === "boolean" ? options : !!options.capture;
    for (const target of this)
      for (const name of tokens(type)) {
        const listener = handler;
        if (isElement2(target)) {
          if (typeof this.#runtime.api.registerDelegatedEvent !== "function")
            throw new Error("defuss-query: load defuss-morph before on()");
          this.#runtime.api.onClearDelegatedEvents?.(clearListeners);
        }
        target.addEventListener(name, listener, capture);
        const entries = nativeListeners.get(target) ?? [];
        if (!entries.some((entry) => entry.type === name && entry.handler === listener && entry.capture === capture))
          entries.push({ type: name, handler: listener, capture });
        nativeListeners.set(target, entries);
      }
    return this;
  }
  off(type, handler) {
    const names = type === void 0 ? void 0 : tokens(type);
    for (const target of this)
      detachListeners(target, names, handler);
    return this;
  }
  /** Dispatch a bubbling, cancelable CustomEvent on every target. */
  trigger(type, detail) {
    for (const target of this) {
      const realm = isNode(target) ? documentOf(target).defaultView : target.window === target ? target : globalThis;
      const Ctor = realm?.CustomEvent ?? globalThis.CustomEvent;
      target.dispatchEvent(new Ctor(type, { detail, bubbles: true, cancelable: true }));
    }
    return this;
  }
};
_a = DfQuery;
function createDf$(morphApi) {
  const dollar = function(input2, context) {
    if (input2 == null || input2 === "")
      return new DfQuery(runtime);
    if (typeof input2 === "function") {
      const doc = documentOf(context);
      const invoke = () => input2(dollar);
      if (doc.readyState === "loading")
        doc.addEventListener("DOMContentLoaded", invoke, { once: true });
      else
        queueMicrotask(invoke);
      return new DfQuery(runtime, [doc]);
    }
    if (typeof input2 === "string") {
      const root = context ?? documentOf();
      return new DfQuery(runtime, input2.trimStart().startsWith("<") ? runtime.dom.create(input2, root) : root.querySelectorAll(input2));
    }
    if (isTarget(input2))
      return new DfQuery(runtime, [input2]);
    if (typeof input2 === "object" && "type" in input2)
      return new DfQuery(runtime, runtime.dom.create(input2, context ?? documentOf()));
    if (typeof input2 === "object" && (Symbol.iterator in input2 || "length" in input2)) {
      const items = Array.from(input2);
      if (!items.every(isTarget))
        throw new TypeError("defuss-query: collections must contain EventTargets");
      return new DfQuery(runtime, items);
    }
    throw new TypeError("defuss-query: expected selector, markup, VNode, EventTarget, or target collection");
  };
  for (const key of Reflect.ownKeys(morphApi)) {
    if ([
      "name",
      "length",
      "prototype",
      "caller",
      "arguments",
      "fn",
      "dom",
      "queryVersion"
    ].includes(String(key)))
      continue;
    Object.defineProperty(dollar, key, {
      value: Reflect.get(morphApi, key),
      writable: true,
      enumerable: true,
      configurable: true
    });
  }
  const runtime = { api: dollar, dom: createDomAdapter(dollar) };
  Object.defineProperties(dollar, {
    fn: { value: DfQuery.prototype },
    dom: { value: runtime.dom },
    queryVersion: { value: QUERY_VERSION },
    [brand]: { value: true }
  });
  return dollar;
}

// node_modules/defuss-query/dist/index.js
var df$ = createDf$(dist_exports);

// node_modules/fflate/esm/browser.js
var u8 = Uint8Array;
var u16 = Uint16Array;
var i32 = Int32Array;
var fleb = new u8([
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  2,
  2,
  2,
  2,
  3,
  3,
  3,
  3,
  4,
  4,
  4,
  4,
  5,
  5,
  5,
  5,
  0,
  /* unused */
  0,
  0,
  /* impossible */
  0
]);
var fdeb = new u8([
  0,
  0,
  0,
  0,
  1,
  1,
  2,
  2,
  3,
  3,
  4,
  4,
  5,
  5,
  6,
  6,
  7,
  7,
  8,
  8,
  9,
  9,
  10,
  10,
  11,
  11,
  12,
  12,
  13,
  13,
  /* unused */
  0,
  0
]);
var clim = new u8([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
var freb = function(eb, start) {
  var b = new u16(31);
  for (var i2 = 0; i2 < 31; ++i2) {
    b[i2] = start += 1 << eb[i2 - 1];
  }
  var r = new i32(b[30]);
  for (var i2 = 1; i2 < 30; ++i2) {
    for (var j = b[i2]; j < b[i2 + 1]; ++j) {
      r[j] = j - b[i2] << 5 | i2;
    }
  }
  return { b, r };
};
var _a2 = freb(fleb, 2);
var fl = _a2.b;
var revfl = _a2.r;
fl[28] = 258, revfl[258] = 28;
var _b = freb(fdeb, 0);
var fd = _b.b;
var revfd = _b.r;
var rev = new u16(32768);
for (i = 0; i < 32768; ++i) {
  x = (i & 43690) >> 1 | (i & 21845) << 1;
  x = (x & 52428) >> 2 | (x & 13107) << 2;
  x = (x & 61680) >> 4 | (x & 3855) << 4;
  rev[i] = ((x & 65280) >> 8 | (x & 255) << 8) >> 1;
}
var x;
var i;
var hMap = (function(cd, mb, r) {
  var s = cd.length;
  var i2 = 0;
  var l = new u16(mb);
  for (; i2 < s; ++i2) {
    if (cd[i2])
      ++l[cd[i2] - 1];
  }
  var le = new u16(mb);
  for (i2 = 1; i2 < mb; ++i2) {
    le[i2] = le[i2 - 1] + l[i2 - 1] << 1;
  }
  var co;
  if (r) {
    co = new u16(1 << mb);
    var rvb = 15 - mb;
    for (i2 = 0; i2 < s; ++i2) {
      if (cd[i2]) {
        var sv = i2 << 4 | cd[i2];
        var r_1 = mb - cd[i2];
        var v = le[cd[i2] - 1]++ << r_1;
        for (var m = v | (1 << r_1) - 1; v <= m; ++v) {
          co[rev[v] >> rvb] = sv;
        }
      }
    }
  } else {
    co = new u16(s);
    for (i2 = 0; i2 < s; ++i2) {
      if (cd[i2]) {
        co[i2] = rev[le[cd[i2] - 1]++] >> 15 - cd[i2];
      }
    }
  }
  return co;
});
var flt = new u8(288);
for (i = 0; i < 144; ++i)
  flt[i] = 8;
var i;
for (i = 144; i < 256; ++i)
  flt[i] = 9;
var i;
for (i = 256; i < 280; ++i)
  flt[i] = 7;
var i;
for (i = 280; i < 288; ++i)
  flt[i] = 8;
var i;
var fdt = new u8(32);
for (i = 0; i < 32; ++i)
  fdt[i] = 5;
var i;
var flrm = /* @__PURE__ */ hMap(flt, 9, 1);
var fdrm = /* @__PURE__ */ hMap(fdt, 5, 1);
var max = function(a) {
  var m = a[0];
  for (var i2 = 1; i2 < a.length; ++i2) {
    if (a[i2] > m)
      m = a[i2];
  }
  return m;
};
var bits = function(d, p, m) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8) >> (p & 7) & m;
};
var bits16 = function(d, p) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8 | d[o + 2] << 16) >> (p & 7);
};
var shft = function(p) {
  return (p + 7) / 8 | 0;
};
var slc = function(v, s, e) {
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  return new u8(v.subarray(s, e));
};
var ec = [
  "unexpected EOF",
  "invalid block type",
  "invalid length/literal",
  "invalid distance",
  "stream finished",
  "no stream handler",
  ,
  "no callback",
  "invalid UTF-8 data",
  "extra field too long",
  "date not in range 1980-2099",
  "filename too long",
  "stream finishing",
  "invalid zip data"
  // determined by unknown compression method
];
var err = function(ind, msg, nt) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt)
    throw e;
  return e;
};
var inflt = function(dat, st, buf, dict) {
  var sl = dat.length, dl = dict ? dict.length : 0;
  if (!sl || st.f && !st.l)
    return buf || new u8(0);
  var noBuf = !buf;
  var resize = noBuf || st.i != 2;
  var noSt = st.i;
  if (noBuf)
    buf = new u8(sl * 3);
  var cbuf = function(l2) {
    var bl = buf.length;
    if (l2 > bl) {
      var nbuf = new u8(Math.max(bl * 2, l2));
      nbuf.set(buf);
      buf = nbuf;
    }
  };
  var final = st.f || 0, pos = st.p || 0, bt = st.b || 0, lm = st.l, dm = st.d, lbt = st.m, dbt = st.n;
  var tbts = sl * 8;
  do {
    if (!lm) {
      final = bits(dat, pos, 1);
      var type = bits(dat, pos + 1, 3);
      pos += 3;
      if (!type) {
        var s = shft(pos) + 4, l = dat[s - 4] | dat[s - 3] << 8, t = s + l;
        if (t > sl) {
          if (noSt)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + l);
        buf.set(dat.subarray(s, t), bt);
        st.b = bt += l, st.p = pos = t * 8, st.f = final;
        continue;
      } else if (type == 1)
        lm = flrm, dm = fdrm, lbt = 9, dbt = 5;
      else if (type == 2) {
        var hLit = bits(dat, pos, 31) + 257, hcLen = bits(dat, pos + 10, 15) + 4;
        var tl = hLit + bits(dat, pos + 5, 31) + 1;
        pos += 14;
        var ldt = new u8(tl);
        var clt = new u8(19);
        for (var i2 = 0; i2 < hcLen; ++i2) {
          clt[clim[i2]] = bits(dat, pos + i2 * 3, 7);
        }
        pos += hcLen * 3;
        var clb = max(clt), clbmsk = (1 << clb) - 1;
        var clm = hMap(clt, clb, 1);
        for (var i2 = 0; i2 < tl; ) {
          var r = clm[bits(dat, pos, clbmsk)];
          pos += r & 15;
          var s = r >> 4;
          if (s < 16) {
            ldt[i2++] = s;
          } else {
            var c = 0, n = 0;
            if (s == 16)
              n = 3 + bits(dat, pos, 3), pos += 2, c = ldt[i2 - 1];
            else if (s == 17)
              n = 3 + bits(dat, pos, 7), pos += 3;
            else if (s == 18)
              n = 11 + bits(dat, pos, 127), pos += 7;
            while (n--)
              ldt[i2++] = c;
          }
        }
        var lt = ldt.subarray(0, hLit), dt = ldt.subarray(hLit);
        lbt = max(lt);
        dbt = max(dt);
        lm = hMap(lt, lbt, 1);
        dm = hMap(dt, dbt, 1);
      } else
        err(1);
      if (pos > tbts) {
        if (noSt)
          err(0);
        break;
      }
    }
    if (resize)
      cbuf(bt + 131072);
    var lms = (1 << lbt) - 1, dms = (1 << dbt) - 1;
    var lpos = pos;
    for (; ; lpos = pos) {
      var c = lm[bits16(dat, pos) & lms], sym = c >> 4;
      pos += c & 15;
      if (pos > tbts) {
        if (noSt)
          err(0);
        break;
      }
      if (!c)
        err(2);
      if (sym < 256)
        buf[bt++] = sym;
      else if (sym == 256) {
        lpos = pos, lm = null;
        break;
      } else {
        var add = sym - 254;
        if (sym > 264) {
          var i2 = sym - 257, b = fleb[i2];
          add = bits(dat, pos, (1 << b) - 1) + fl[i2];
          pos += b;
        }
        var d = dm[bits16(dat, pos) & dms], dsym = d >> 4;
        if (!d)
          err(3);
        pos += d & 15;
        var dt = fd[dsym];
        if (dsym > 3) {
          var b = fdeb[dsym];
          dt += bits16(dat, pos) & (1 << b) - 1, pos += b;
        }
        if (pos > tbts) {
          if (noSt)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + 131072);
        var end = bt + add;
        if (bt < dt) {
          var shift = dl - dt, dend = Math.min(dt, end);
          if (shift + bt < 0)
            err(3);
          for (; bt < dend; ++bt)
            buf[bt] = dict[shift + bt];
        }
        for (; bt < end; ++bt)
          buf[bt] = buf[bt - dt];
      }
    }
    st.l = lm, st.p = lpos, st.b = bt, st.f = final;
    if (lm)
      final = 1, st.m = lbt, st.d = dm, st.n = dbt;
  } while (!final);
  return bt != buf.length && noBuf ? slc(buf, 0, bt) : buf.subarray(0, bt);
};
var et = /* @__PURE__ */ new u8(0);
var b2 = function(d, b) {
  return d[b] | d[b + 1] << 8;
};
var b4 = function(d, b) {
  return (d[b] | d[b + 1] << 8 | d[b + 2] << 16 | d[b + 3] << 24) >>> 0;
};
var b8 = function(d, b) {
  return b4(d, b) + b4(d, b + 4) * 4294967296;
};
function inflateSync(data, opts) {
  return inflt(data, { i: 2 }, opts && opts.out, opts && opts.dictionary);
}
var td = typeof TextDecoder != "undefined" && /* @__PURE__ */ new TextDecoder();
var tds = 0;
try {
  td.decode(et, { stream: true });
  tds = 1;
} catch (e) {
}
var dutf8 = function(d) {
  for (var r = "", i2 = 0; ; ) {
    var c = d[i2++];
    var eb = (c > 127) + (c > 223) + (c > 239);
    if (i2 + eb > d.length)
      return { s: r, r: slc(d, i2 - 1) };
    if (!eb)
      r += String.fromCharCode(c);
    else if (eb == 3) {
      c = ((c & 15) << 18 | (d[i2++] & 63) << 12 | (d[i2++] & 63) << 6 | d[i2++] & 63) - 65536, r += String.fromCharCode(55296 | c >> 10, 56320 | c & 1023);
    } else if (eb & 1)
      r += String.fromCharCode((c & 31) << 6 | d[i2++] & 63);
    else
      r += String.fromCharCode((c & 15) << 12 | (d[i2++] & 63) << 6 | d[i2++] & 63);
  }
};
function strFromU8(dat, latin1) {
  if (latin1) {
    var r = "";
    for (var i2 = 0; i2 < dat.length; i2 += 16384)
      r += String.fromCharCode.apply(null, dat.subarray(i2, i2 + 16384));
    return r;
  } else if (td) {
    return td.decode(dat);
  } else {
    var _a3 = dutf8(dat), s = _a3.s, r = _a3.r;
    if (r.length)
      err(8);
    return s;
  }
}
var slzh = function(d, b) {
  return b + 30 + b2(d, b + 26) + b2(d, b + 28);
};
var zh = function(d, b, z) {
  var fnl = b2(d, b + 28), fn = strFromU8(d.subarray(b + 46, b + 46 + fnl), !(b2(d, b + 8) & 2048)), es = b + 46 + fnl, bs = b4(d, b + 20);
  var _a3 = z && bs == 4294967295 ? z64e(d, es) : [bs, b4(d, b + 24), b4(d, b + 42)], sc = _a3[0], su = _a3[1], off = _a3[2];
  return [b2(d, b + 10), sc, su, fn, es + b2(d, b + 30) + b2(d, b + 32), off];
};
var z64e = function(d, b) {
  for (; b2(d, b) != 1; b += 4 + b2(d, b + 2))
    ;
  return [b8(d, b + 12), b8(d, b + 4), b8(d, b + 20)];
};
function unzipSync(data, opts) {
  var files = {};
  var e = data.length - 22;
  for (; b4(data, e) != 101010256; --e) {
    if (!e || data.length - e > 65558)
      err(13);
  }
  ;
  var c = b2(data, e + 8);
  if (!c)
    return {};
  var o = b4(data, e + 16);
  var z = o == 4294967295 || c == 65535;
  if (z) {
    var ze = b4(data, e - 12);
    z = b4(data, ze) == 101075792;
    if (z) {
      c = b4(data, ze + 32);
      o = b4(data, ze + 48);
    }
  }
  var fltr = opts && opts.filter;
  for (var i2 = 0; i2 < c; ++i2) {
    var _a3 = zh(data, o, z), c_2 = _a3[0], sc = _a3[1], su = _a3[2], fn = _a3[3], no = _a3[4], off = _a3[5], b = slzh(data, off);
    o = no;
    if (!fltr || fltr({
      name: fn,
      size: sc,
      originalSize: su,
      compression: c_2
    })) {
      if (!c_2)
        files[fn] = slc(data, b, b + sc);
      else if (c_2 == 8)
        files[fn] = inflateSync(data.subarray(b, b + sc), { out: new u8(su) });
      else
        err(14, "unknown compression type " + c_2);
    }
  }
  return files;
}

// demo/firmware.ts
var size = 512 * 1024;
async function readFirmware(file) {
  if (file.size > size * 4 || !file.size)
    throw new Error(
      "Choose a 512 KiB BIN image or its ZIP archive (up to 2 MiB)."
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4) {
    if (bytes.length !== size)
      throw new Error("Expected exactly 512 KiB of raw flash.");
    return bytes;
  }
  let images2 = 0;
  const files = unzipSync(bytes, {
    filter: (entry) => {
      if (entry.name.split("/").some((part) => part.startsWith(".") || part === "__MACOSX") || !/\.(bin|rom)$/i.test(entry.name) || entry.originalSize !== size)
        return false;
      if (++images2 > 1)
        throw new Error(
          "ZIP contains multiple firmware images. Choose a single BIN."
        );
      return true;
    }
  });
  const result = Object.values(files)[0];
  if (images2 !== 1 || result?.length !== size)
    throw new Error("ZIP must contain one 512 KiB BIN or ROM file.");
  return result;
}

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
var noteNames = [
  "C",
  "C\u266F",
  "D",
  "D\u266F",
  "E",
  "F",
  "F\u266F",
  "G",
  "G\u266F",
  "A",
  "A\u266F",
  "B"
];
var noteName = (n) => noteNames[n % 12] + (Math.floor(n / 12) - 1);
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
  phrase.forEach((note, i2) => {
    if (!note) return;
    const accent = i2 % 4 === 0 ? velocity : Math.max(1, Math.round(velocity * 0.84));
    events.push(
      {
        frame: firstFrame + Math.round(i2 * step),
        bytes: Uint8Array.of(144, note, accent)
      },
      {
        frame: firstFrame + Math.round((i2 + 0.76) * step),
        bytes: Uint8Array.of(128, note, 0)
      }
    );
  });
  return { events, step, frames: Math.round(phrase.length * step) };
}
function wav(left, right, sampleRate, gain) {
  if (left.length !== right.length || !Number.isSafeInteger(sampleRate) || sampleRate <= 0 || !Number.isFinite(gain) || gain < 0 || left.length > (4294967295 - 36) / 4)
    throw new RangeError("Invalid PCM");
  const bytes = new ArrayBuffer(44 + left.length * 4);
  const view = new DataView(bytes);
  const tag = (offset, value) => {
    for (let i2 = 0; i2 < value.length; i2++)
      view.setUint8(offset + i2, value.charCodeAt(i2));
  };
  tag(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, bytes.byteLength - 44, true);
  function pcm(sample) {
    const scaled = Math.max(-1, Math.min(1, sample * gain));
    return Math.round(scaled * (scaled < 0 ? 32768 : 32767));
  }
  for (let i2 = 0; i2 < left.length; i2++) {
    view.setInt16(44 + i2 * 4, pcm(left[i2]), true);
    view.setInt16(46 + i2 * 4, pcm(right[i2]), true);
  }
  return bytes;
}

// demo/app.ts
var el = (id) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node;
};
var input = (id) => el(id);
var button = (id) => el(id);
var say = (id, value) => {
  if (el(id).textContent !== value) df$(el(id)).text(value);
};
var errorText = (error) => error instanceof Error ? error.message : String(error);
var digits = (value) => value.toString().padStart(3, "0");
var assetBase = new URL("../dist/", location.href);
var model = () => el("model").value;
var execution = (of = model()) => of === "jp8000" && el("jp-timing").value === "desktop-jit" ? "desktop-jit" : "jit";
var modelName = (of) => of === "jp8000" ? "JP-8000" : "Virus B";
var noteSources = /* @__PURE__ */ new Map();
var baseMin = 24;
var baseMax = 84;
var base = 60;
var firmware;
var filename = "";
var images = /* @__PURE__ */ new Map();
var phase = "empty";
var generation = 0;
var live;
var rack = [];
var busy;
var boot;
var audio;
var volume;
var analyser;
var exportJobs = [];
var sequence;
var highlighted = -1;
var trace = new Float32Array(512);
function state(next, detail) {
  phase = next;
  const active = phase === "live";
  const busy2 = phase === "booting" || phase === "reading";
  const supported = window.isSecureContext && window.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined" && typeof AudioWorkletNode !== "undefined";
  const titles = {
    empty: "Load firmware",
    ready: "Firmware selected",
    reading: "Reading local file",
    booting: "Starting instrument",
    live: "Instrument online",
    error: "Instrument attention"
  };
  say("connection-title", titles[next]);
  el("status-led").dataset.state = next;
  say(
    "status",
    !supported ? "Live audio requires localhost or HTTPS with cross-origin isolation headers." : detail ?? (filename ? filename : "Choose or drop a local 512 KiB BIN or its ZIP archive.")
  );
  el("model").disabled = active || busy2;
  el("lookahead").disabled = active || busy2;
  el("rack").disabled = active || busy2;
  el("jp-timing-control").hidden = model() !== "jp8000";
  el("jp-timing").disabled = active || busy2 || exportJobs.length > 0;
  button("browse").disabled = active || busy2;
  button("power").disabled = !supported || !firmware || phase === "reading";
  say(
    "power-label",
    active ? "Power off" : phase === "booting" ? "Cancel start" : "Start audio"
  );
  button("export").disabled = !firmware || phase === "reading" || phase === "booting";
  button("phrase-play").disabled = !active;
  button("panic").disabled = !active;
  input("modulation").disabled = !active;
  input("program").disabled = !active;
  button("program-down").disabled = !active || Number(input("program").value) === 1;
  button("program-up").disabled = !active || Number(input("program").value) === 128;
  for (const key of el("keys").querySelectorAll("button"))
    key.disabled = !active;
  say(
    "scope-state",
    active ? "Live" : phase === "booting" ? "Booting" : "Standby"
  );
  say(
    "rate",
    active && audio ? `${(audio.sampleRate / 1e3).toFixed(1)} kHz` : "\u2014 kHz"
  );
  if (!active) {
    say("level", "\u2212\u221E dBFS");
    say("runtime-summary", phase === "booting" ? "Starting" : "Offline");
    drawScope();
    updateStats();
  }
}
async function selectFile(file) {
  if (!file || phase === "live" || phase === "booting") return;
  stopExport();
  const version = ++generation;
  state("reading", file.name);
  try {
    const bytes = await readFirmware(file);
    const { identifyFirmware: identifyFirmware2 } = await Promise.resolve().then(() => (init_src(), src_exports));
    const detected = await identifyFirmware2(bytes);
    if (version !== generation) return;
    if (model() !== detected) {
      el("model").value = detected;
      resetControls();
    }
    firmware = bytes;
    filename = file.name;
    images.set(detected, { bytes, filename });
    rackInfo();
    state(
      "ready",
      `${filename} \xB7 ${(bytes.length / 1024).toFixed(0)} KiB \xB7 Local memory`
    );
  } catch (error) {
    if (version !== generation) return;
    firmware = void 0;
    filename = "";
    state("error", errorText(error));
  }
}
async function power() {
  if (phase === "booting" || phase === "live") {
    await shutdown();
    return;
  }
  if (!firmware) return;
  const version = ++generation;
  state("booting", `${filename} \xB7 Booting firmware in the audio worker\u2026`);
  let candidate;
  let modules = [];
  let ctx;
  try {
    ctx = new AudioContext({ latencyHint: "interactive" });
    audio = ctx;
    await ctx.resume();
    if (version !== generation) return;
    const controller = new AbortController();
    boot = controller;
    const { VaSynth: Instrument } = await Promise.resolve().then(() => (init_src(), src_exports));
    if (version !== generation) return;
    const opened = await Promise.allSettled(
      rackModels().map(
        (of) => Instrument.open({
          model: of,
          firmware: images.get(of).bytes.slice(),
          context: ctx,
          latencyFrames: Number(el("lookahead").value),
          assetBase,
          mode: execution(of),
          signal: controller.signal
        })
      )
    );
    modules = opened.flatMap((r) => r.status === "fulfilled" ? [r.value] : []);
    candidate = modules[0];
    const failed = opened.find((r) => r.status === "rejected");
    if (failed || version !== generation) {
      await Promise.all(modules.map((m) => m.close().catch(() => void 0)));
      candidate = void 0;
      if (failed) throw failed.reason;
      return;
    }
    if (boot === controller) boot = void 0;
    volume = ctx.createGain();
    volume.gain.value = masterGain();
    analyser = ctx.createAnalyser();
    analyser.fftSize = trace.length;
    volume.connect(analyser).connect(ctx.destination);
    for (const module of modules) {
      module.output.connect(volume);
      await module.send(Uint8Array.of(192, Number(input("program").value) - 1));
      await module.send(Uint8Array.of(176, 1, Number(input("modulation").value)));
    }
    if (version !== generation) {
      await Promise.all(modules.map((m) => m.close().catch(() => void 0)));
      candidate = void 0;
      return;
    }
    rack = modules;
    busy = void 0;
    live = candidate;
    ctx.onstatechange = () => {
      if (audio === ctx && ctx?.state !== "running") quiet();
    };
    state("live", `${filename} \xB7 MIDI channel 1`);
    requestAnimationFrame(paint);
  } catch (error) {
    await Promise.all(modules.map((m) => m.close().catch(() => void 0)));
    if (version !== generation) return;
    boot = void 0;
    await ctx?.close().catch(() => void 0);
    audio = void 0;
    analyser = void 0;
    volume = void 0;
    live = void 0;
    rack = [];
    state("error", errorText(error));
  }
}
async function shutdown() {
  ++generation;
  boot?.abort();
  boot = void 0;
  const modules = rack, ctx = audio;
  live = void 0;
  rack = [];
  audio = void 0;
  analyser = void 0;
  volume = void 0;
  noteSources.clear();
  lightKeys();
  endSequence();
  stopExport();
  if (ctx) ctx.onstatechange = null;
  state(firmware ? "ready" : "empty");
  await Promise.all(modules.map((m) => m.close().catch(() => void 0)));
  if (ctx && ctx.state !== "closed") await ctx.close().catch(() => void 0);
}
function send(...bytes) {
  const modules = rack;
  for (const synth of modules)
    void synth.send(Uint8Array.from(bytes)).catch((error) => {
      if (modules === rack) say("phrase-status", errorText(error));
    });
}
function rackModels() {
  const loaded = [model(), ...[...images.keys()].filter((m) => m !== model())];
  return Array.from({ length: Number(el("rack").value) }, (_, i2) => loaded[i2 % loaded.length]);
}
function rackInfo() {
  const counts = /* @__PURE__ */ new Map();
  if (images.has(model())) for (const m of rackModels()) counts.set(m, (counts.get(m) ?? 0) + 1);
  say(
    "rack-info",
    [...counts].map(([m, n]) => `${modelName(m)} \xD7${n}`).join(" \xB7 ") + (counts.size ? ` \xB7 ${[...counts.values()].reduce((a, b) => a + b)} render threads` : "")
  );
}
function masterGain() {
  return 10 ** (Number(input("gain").value) / 20);
}
function setProgram(value) {
  input("program").value = String(Math.max(1, Math.min(128, value)));
  const program = Number(input("program").value);
  say("patch-number", digits(program));
  button("program-down").disabled = !live || program === 1;
  button("program-up").disabled = !live || program === 128;
  send(192, program - 1);
}
function renderKeyboard() {
  const bindings = new Map(
    [...noteKeys].map(([key, index]) => [index, key.slice(3)])
  );
  const keys2 = [];
  for (let offset = 0; offset <= 24; offset++) {
    const number = base + offset, name = noteName(number), black = name.includes("\u266F");
    const label = bindings.get(offset) ?? "";
    keys2.push(
      `<button type="button" class="key ${black ? "black" : "white"}" id="note-${number}" data-note="${number}" aria-label="${name}${label ? ` (key ${label})` : ""}" aria-pressed="false" ${live ? "" : "disabled"}><span class="binding">${label}</span>${!black && offset % 12 === 0 ? `<span class="pitch">${name}</span>` : ""}</button>`
    );
  }
  morph(el("keys"), keys2.join(""));
  let whiteCount = 0;
  for (const key of el("keys").querySelectorAll("[data-note]")) {
    if (key.classList.contains("white")) whiteCount++;
    else key.style.setProperty("--x", `${whiteCount / 15 * 100}%`);
  }
  say("octave-range", `${noteName(base)} \u2013 ${noteName(base + 24)}`);
  button("oct-down").disabled = base <= baseMin;
  button("oct-up").disabled = base >= baseMax;
  lightKeys();
}
function press(source, note) {
  if (!live || noteSources.get(source) === note) return;
  release(source);
  const already = [...noteSources.values()].includes(note);
  noteSources.set(source, note);
  if (!already) send(144, note, Number(input("velocity").value));
  lightKeys();
}
function release(source) {
  const note = noteSources.get(source);
  if (note === void 0) return;
  noteSources.delete(source);
  if (![...noteSources.values()].includes(note)) send(128, note, 0);
  lightKeys();
}
function lightKeys() {
  const notes = new Set(noteSources.values());
  for (const key of el("keys").querySelectorAll("[data-note]")) {
    const active = notes.has(Number(key.dataset.note));
    if (active !== key.hasAttribute("data-active")) {
      key.toggleAttribute("data-active", active);
      key.setAttribute("aria-pressed", String(active));
    }
  }
}
function octave(delta) {
  base = Math.max(baseMin, Math.min(baseMax, base + 12 * delta));
  for (const id of noteSources.keys()) release(id);
  renderKeyboard();
}
function quiet() {
  const modules = rack;
  noteSources.clear();
  lightKeys();
  endSequence();
  void Promise.all(
    modules.flatMap((synth) => [
      synth.clear(),
      synth.send(Uint8Array.of(176, 64, 0)),
      synth.send(Uint8Array.of(176, 123, 0)),
      synth.send(Uint8Array.of(176, 120, 0))
    ])
  ).catch((error) => {
    if (modules === rack) say("phrase-status", errorText(error));
  });
}
function tempo() {
  const n = Number(input("tempo").value);
  if (!Number.isInteger(n) || n < 60 || n > 200)
    throw new Error("Choose a tempo between 60 and 200 BPM.");
  return n;
}
function endSequence() {
  sequence = void 0;
  highlighted = -1;
  for (const step of el("steps").children) step.removeAttribute("data-current");
  say("phrase-play", "\u25B6\u3000Play phrase");
}
async function playPhrase() {
  if (sequence) {
    quiet();
    say("phrase-status", "Stopped.");
    return;
  }
  const synth = live, modules = rack;
  if (!audio || !synth) return;
  try {
    const bpm = tempo();
    const lead = Math.ceil(audio.sampleRate * 0.12);
    const plans = modules.map((m) => {
      const stats = m.stats();
      return score(audio.sampleRate, bpm, Number(input("velocity").value), stats.frame + lead);
    });
    const start = synth.stats().frame + lead, pattern = plans[0];
    sequence = { start, step: pattern.step, end: start + pattern.frames };
    say("phrase-play", "\u25A0\u3000Stop phrase");
    await Promise.all(modules.map((m, i2) => m.schedule(plans[i2].events)));
    if (synth === live && sequence)
      say("phrase-status", `Playing two bars \xB7 F minor \xB7 ${bpm} BPM`);
  } catch (error) {
    endSequence();
    say("phrase-status", errorText(error));
  }
}
function drawScope() {
  const canvas = el("scope"), context = canvas.getContext("2d");
  if (!context) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.round(canvas.clientWidth * ratio)), height = Math.max(1, Math.round(canvas.clientHeight * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.clearRect(0, 0, width, height);
  context.lineWidth = ratio;
  context.strokeStyle = "#344436";
  context.beginPath();
  for (let i2 = 0; i2 < 9; i2++) {
    const x2 = i2 * width / 8;
    context.moveTo(x2, 0);
    context.lineTo(x2, height);
  }
  for (let i2 = 1; i2 <= 3; i2++) {
    const y = i2 * height / 4;
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();
  if (analyser) analyser.getFloatTimeDomainData(trace);
  else trace.fill(0);
  let peak = 0;
  context.beginPath();
  context.strokeStyle = "#c1e39b";
  context.lineWidth = 1.35 * ratio;
  for (let i2 = 0; i2 < trace.length; i2++) {
    const sample = trace[i2];
    peak = Math.max(peak, Math.abs(sample));
    const x2 = i2 / (trace.length - 1) * width, y = height * (0.5 - sample * 0.46);
    if (i2 === 0) context.moveTo(x2, y);
    else context.lineTo(x2, y);
  }
  context.stroke();
  say(
    "level",
    peak > 1e-5 ? `${(20 * Math.log10(peak)).toFixed(1)} dBFS` : "\u2212\u221E dBFS"
  );
}
function rackMetrics() {
  if (!rack.length) return [];
  const all = rack.map((m) => m.stats()), ms = all.reduce((sum, s) => sum + (s.renderBusyMs ?? 0), 0), at = performance.now();
  const load = busy && at > busy.at ? (ms - busy.ms) / (at - busy.at) : void 0;
  busy = { at, ms };
  return [
    ["Rack modules", rack.length],
    ["Rack underruns", all.reduce((sum, s) => sum + (s.underruns ?? 0), 0)],
    ["Rack render load (cores)", load === void 0 ? void 0 : Math.round(load * 100) / 100]
  ];
}
function updateStats() {
  const stats = live?.stats();
  const safe = (value) => typeof value === "number" && Number.isFinite(value) ? String(value) : "\u2014";
  const metrics = [
    ["JIT enabled", stats?.jitEnabled],
    ["JIT modules compiled", stats?.jitModules],
    ...model() === "jp8000" ? [
      ["Desktop timing enabled", stats?.desktopTiming],
      ["JIT frames", stats?.jitCompiledFrames],
      ["Interpreter fallback frames", stats?.jitFallbackFrames]
    ] : [
      ["JIT guest instructions", stats?.jitCompiledInstructions],
      ["Interpreter guest instructions", stats?.jitInterpreterInstructions]
    ],
    ["Production frame", stats?.frame],
    ["Producer p99 upper bound (\xB5s)", stats?.producerP99UpperUs],
    ["Timed worklet quanta", stats?.timedWorkletQuanta],
    [
      "Worklet p99 upper bound (\xB5s)",
      stats?.timedWorkletQuanta ? stats.workletP99UpperUs : void 0
    ],
    ["Buffered frames", stats?.bufferedFrames],
    ["Queued events", stats?.queuedEvents],
    ["Late events", stats?.lateEvents],
    ["Underruns", stats?.underruns],
    ["Underrun frames", stats?.underrunFrames],
    ["Worklet output frames", stats?.outputFrames],
    ...rackMetrics()
  ];
  morph(
    el("metrics"),
    metrics.map(([key, value]) => `<dt>${key}</dt><dd>${safe(value)}</dd>`).join("")
  );
  if (stats)
    say(
      "runtime-summary",
      `Live \xB7 ${safe(stats.bufferedFrames)} buffered frames`
    );
}
var lastDraw = 0;
var lastStats = 0;
function paint(timestamp) {
  if (!live) return;
  const failed = rack.find((m) => m.failure);
  if (failed) {
    const message = failed.failure.message;
    void shutdown();
    state("error", message);
    return;
  }
  if (timestamp - lastDraw >= 32) {
    drawScope();
    lastDraw = timestamp;
  }
  if (timestamp - lastStats >= 500) {
    updateStats();
    lastStats = timestamp;
  }
  if (sequence) {
    const stats = live.stats(), audible = stats.frame - stats.bufferedFrames;
    const step = Math.floor((audible - sequence.start) / sequence.step);
    if (audible >= sequence.end) {
      endSequence();
      say("phrase-status", "Phrase complete.");
    } else if (step >= 0 && step !== highlighted) {
      el("steps").children[highlighted]?.removeAttribute("data-current");
      el("steps").children[step]?.setAttribute("data-current", "");
      highlighted = step;
    }
  }
  requestAnimationFrame(paint);
}
function stopExport() {
  if (!exportJobs.length) return;
  for (const job of exportJobs) job.terminate();
  exportJobs = [];
  say("export", "Export WAV");
  el("jp-timing").disabled = phase === "live" || phase === "booting";
}
function exportWav() {
  if (exportJobs.length) {
    stopExport();
    say("phrase-status", "Export cancelled.");
    return;
  }
  if (!firmware) return;
  try {
    const bpm = tempo(), models = rackModels(), gain = masterGain();
    const parts = [], progress = models.map(() => 0);
    el("jp-timing").disabled = true;
    say("export", "Cancel export");
    say("phrase-status", "Opening the offline engine\u2026");
    const jobs = models.map((of, index) => {
      const worker = new Worker(new URL("./render-worker.js", location.href), { type: "module" });
      worker.onmessage = ({ data }) => {
        if (!exportJobs.includes(worker)) return;
        if (data.error) {
          stopExport();
          say("phrase-status", String(data.error));
          return;
        }
        if (typeof data.progress === "number") {
          progress[index] = data.progress;
          say("phrase-status", `Rendering ${Math.round(progress.reduce((a, b) => a + b) / models.length * 100)}%`);
          return;
        }
        parts[index] = { left: new Float32Array(data.left), right: new Float32Array(data.right) };
        if (parts.filter(Boolean).length < models.length) return;
        const length = Math.max(...parts.map((p) => p.left.length)), left = new Float32Array(length), right = new Float32Array(length);
        for (const part of parts)
          for (let i2 = 0; i2 < part.left.length; i2++) {
            left[i2] += part.left[i2];
            right[i2] += part.right[i2];
          }
        const url = URL.createObjectURL(new Blob([wav(left, right, 48e3, gain)], { type: "audio/wav" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `night-transit-${models.length > 1 ? "rack" : model()}-${bpm}bpm.wav`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2e3);
        stopExport();
        say("phrase-status", "Exported stereo WAV \xB7 48 kHz / 16-bit.");
      };
      worker.onerror = (event) => {
        stopExport();
        say("phrase-status", event.message || "The export worker stopped.");
      };
      const copy = images.get(of).bytes.slice();
      worker.postMessage(
        {
          model: of,
          mode: execution(of),
          firmware: copy,
          assetBase: assetBase.href,
          sampleRate: 48e3,
          bpm,
          velocity: Number(input("velocity").value),
          program: Number(input("program").value),
          modulation: Number(input("modulation").value)
        },
        [copy.buffer]
      );
      return worker;
    });
    exportJobs = jobs;
  } catch (error) {
    stopExport();
    say("phrase-status", errorText(error));
  }
}
for (const [id, handler] of Object.entries({
  browse: () => input("firmware").click(),
  power,
  export: exportWav,
  panic: quiet,
  "phrase-play": playPhrase,
  "program-up": () => setProgram(Number(input("program").value) + 1),
  "program-down": () => setProgram(Number(input("program").value) - 1),
  "oct-up": () => octave(1),
  "oct-down": () => octave(-1)
}))
  df$(button(id)).on("click", () => {
    void handler();
  });
input("firmware").addEventListener("change", () => {
  const file = input("firmware").files?.[0];
  input("firmware").value = "";
  void selectFile(file);
});
function resetControls() {
  setProgram(1);
  input("modulation").value = "0";
  say("mod-value", "000");
  say(
    "model-info",
    model() === "jp8000" ? "Roland / JE-8086" : "Access / Osirus"
  );
}
el("model").addEventListener("change", () => {
  ++generation;
  stopExport();
  const image = images.get(model());
  firmware = image?.bytes;
  filename = image?.filename ?? "";
  resetControls();
  rackInfo();
  state(firmware ? "ready" : "empty");
});
el("rack").addEventListener("change", rackInfo);
var zone = el("dropzone");
zone.addEventListener("dragover", (event) => {
  event.preventDefault();
  if (phase !== "live" && phase !== "booting") zone.dataset.drag = "";
});
zone.addEventListener("dragleave", (event) => {
  if (!(event.relatedTarget instanceof Node) || !zone.contains(event.relatedTarget))
    zone.removeAttribute("data-drag");
});
zone.addEventListener("drop", (event) => {
  event.preventDefault();
  zone.removeAttribute("data-drag");
  void selectFile(event.dataTransfer?.files[0]);
});
input("program").addEventListener(
  "input",
  () => setProgram(Number(input("program").value))
);
input("modulation").addEventListener("input", () => {
  const n = Number(input("modulation").value);
  say("mod-value", digits(n));
  send(176, 1, n);
});
input("velocity").addEventListener(
  "input",
  () => say("velocity-value", digits(Number(input("velocity").value)))
);
input("gain").addEventListener("input", () => {
  say("gain-value", input("gain").value.replace("-", "\u2212"));
  if (audio && volume)
    volume.gain.setTargetAtTime(masterGain(), audio.currentTime, 0.01);
});
var keys = el("keys");
keys.addEventListener("pointerdown", (event) => {
  const key = event.target.closest(
    "[data-note]"
  );
  if (!key || key.disabled || event.button !== 0) return;
  event.preventDefault();
  key.focus({ preventScroll: true });
  key.setPointerCapture(event.pointerId);
  press(`pointer:${event.pointerId}`, Number(key.dataset.note));
});
for (const type of [
  "pointerup",
  "pointercancel",
  "lostpointercapture"
])
  keys.addEventListener(type, (event) => release(`pointer:${event.pointerId}`));
window.addEventListener("keydown", (event) => {
  const target = event.target;
  if (event.ctrlKey || event.altKey || event.metaKey || target?.matches("input,select,textarea,[contenteditable=true]"))
    return;
  if (event.code === "Escape") {
    quiet();
    return;
  }
  if (event.repeat) return;
  if (event.code === "KeyZ" || event.code === "KeyX") {
    event.preventDefault();
    octave(event.code === "KeyZ" ? -1 : 1);
    return;
  }
  if (!live) return;
  const index = noteKeys.get(event.code);
  if (index !== void 0) {
    event.preventDefault();
    press(`key:${event.code}`, base + index);
  } else if ((event.code === "Space" || event.code === "Enter") && target?.dataset.note !== void 0) {
    event.preventDefault();
    press(`key:${event.code}`, Number(target.dataset.note));
  }
});
window.addEventListener("keyup", (event) => release(`key:${event.code}`));
window.addEventListener("blur", quiet);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) quiet();
});
window.addEventListener("pagehide", () => {
  void shutdown();
});
window.addEventListener("resize", () => {
  if (!live) drawScope();
});
morph(
  el("steps"),
  phrase.map(
    (note, index) => `<span class="step" title="Step ${index + 1} \xB7 ${note ? noteName(note) : "Rest"}"><i></i></span>`
  ).join("")
);
phrase.forEach(
  (note, index) => el("steps").children[index].style.setProperty(
    "--level",
    note ? `${30 + (note - 60) * 4}%` : "0%"
  )
);
renderKeyboard();
state("empty");
