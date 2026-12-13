var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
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
      push(elements3, length, offset = 0) {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        if ((wr + 1) % this._storage_capacity() === rd) {
          return 0;
        }
        const len = length !== void 0 ? length : elements3.length;
        const to_write = Math.min(this._available_write(rd, wr), len);
        const first_part = Math.min(this._storage_capacity() - wr, to_write);
        const second_part = to_write - first_part;
        this._copy(elements3, offset, this.storage, wr, first_part);
        this._copy(elements3, offset + first_part, this.storage, 0, second_part);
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
      pop(elements3, length, offset = 0) {
        const rd = Atomics.load(this.read_ptr, 0);
        const wr = Atomics.load(this.write_ptr, 0);
        if (wr === rd) {
          return 0;
        }
        const len = length !== void 0 ? length : elements3.length;
        const to_read = Math.min(this._available_read(rd, wr), len);
        const first_part = Math.min(this._storage_capacity() - rd, to_read);
        const second_part = to_read - first_part;
        this._copy(this.storage, rd, elements3, offset, first_part);
        this._copy(this.storage, 0, elements3, offset + first_part, second_part);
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
        let i = 0;
        const unrollFactor = 16;
        for (; i <= size2 - unrollFactor; i += unrollFactor) {
          output[offset_output + i] = input2[offset_input + i];
          output[offset_output + i + 1] = input2[offset_input + i + 1];
          output[offset_output + i + 2] = input2[offset_input + i + 2];
          output[offset_output + i + 3] = input2[offset_input + i + 3];
          output[offset_output + i + 4] = input2[offset_input + i + 4];
          output[offset_output + i + 5] = input2[offset_input + i + 5];
          output[offset_output + i + 6] = input2[offset_input + i + 6];
          output[offset_output + i + 7] = input2[offset_input + i + 7];
          output[offset_output + i + 8] = input2[offset_input + i + 8];
          output[offset_output + i + 9] = input2[offset_input + i + 9];
          output[offset_output + i + 10] = input2[offset_input + i + 10];
          output[offset_output + i + 11] = input2[offset_input + i + 11];
          output[offset_output + i + 12] = input2[offset_input + i + 12];
          output[offset_output + i + 13] = input2[offset_input + i + 13];
          output[offset_output + i + 14] = input2[offset_input + i + 14];
          output[offset_output + i + 15] = input2[offset_input + i + 15];
        }
        for (; i < size2; i++) {
          output[offset_output + i] = input2[offset_input + i];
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
          for (let i = 0; i < n; i++) {
            this.scratch[2 * i] = left[offset + i];
            this.scratch[2 * i + 1] = right[offset + i];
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
          for (let i = 0; i < n; i++) {
            left[offset + i] = this.scratch[2 * i];
            right[offset + i] = this.scratch[2 * i + 1];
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
        for (let i = 0; i < BINS; i++) samples += Atomics.load(this.hist, offset + i) >>> 0;
        const maxUs = Atomics.load(this.maxMicros, group) >>> 0;
        let accumulated = 0, p99UpperUs = 0;
        for (let i = 0; samples > 0 && i < BINS; i++) {
          accumulated += Atomics.load(this.hist, offset + i) >>> 0;
          if (accumulated >= Math.ceil(samples * 0.99)) {
            p99UpperUs = i === BINS - 1 ? maxUs : Math.min(maxUs, upperMicros(i));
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
  for (let i = 1; i < end; i++) if (bytes[i] >= 128) throw new RangeError("Status byte inside MIDI data");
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
      /** MIDI the instrument sent since the last call (whole messages in render order), such as the JL8000's display
       *  and LED messages (0xF0 0x7D …); empty when there is none. VERIFIED: tests/panel.test.ts reads them offline. */
      takeMidiOut() {
        this.requireOpen();
        return this.device.takeMidiOut();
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
          else if (data.type === "midi") this.midiOut(data.bytes);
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
      midiListener;
      early = [];
      earlyBytes = 0;
      /** Called with the MIDI the instrument sends (whole messages, in order), about one render block ahead of the audio.
       *  What it sent before a listener was set, such as during open()'s preroll, is kept (the newest 1 MiB) and delivered
       *  when one is. VERIFIED: docs/jl8000/browser_check.py reads the display a 4 s preroll's boot left. */
      get onmidiout() {
        return this.midiListener;
      }
      set onmidiout(listener) {
        this.midiListener = listener;
        if (!listener) return;
        const early = this.early;
        this.early = [];
        this.earlyBytes = 0;
        for (const bytes of early) listener(bytes);
      }
      midiOut(bytes) {
        if (this.midiListener) {
          this.midiListener(bytes);
          return;
        }
        this.early.push(bytes);
        this.earlyBytes += bytes.length;
        while (this.earlyBytes > 1024 * 1024) this.earlyBytes -= this.early.shift().length;
      }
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
          await Promise.race([synth.post({ op: "init", model: options.model, firmware: firmware2, rate, base: base2.href, mode: options.mode, pipe: storage, initialEvents: options.initialEvents, preroll, allowUnverified: options.allowUnverifiedFirmware === true }, [firmware2.buffer]), stopped]);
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
        return new Promise((resolve3, reject) => {
          this.requests.set(id, { resolve: resolve3, reject });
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
        this.closing = new Promise((resolve3) => {
          const finish2 = () => {
            this.fail(new Error("Synth closed"), false);
            resolve3();
          };
          const timer = setTimeout(finish2, 250);
          void this.post({ op: "close" }).catch(() => {
          }).finally(() => {
            clearTimeout(timer);
            finish2();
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
      sign(bits) {
        this.constant(32 - bits);
        this.op(116);
        this.constant(32 - bits);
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
  const u8 = new Uint8Array(memory.buffer), view = new DataView(memory.buffer);
  return { activeNext: u8[at.activeN] !== 0, start: view.getUint16(at.start, true), activeCurrent: u8[at.activeC] !== 0, commit: view.getUint16(at.commit, true) };
}
function compile(memory, desc, tick2, start, end, entry, live2) {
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
  const segment = (eram, finish2) => {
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
    finish2?.(emit);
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
  const instance = new WebAssembly.Instance(module, { e: { m: memory, t: tick2 } });
  return { run: instance.exports.run, bytes: bytes.length };
}
function predictEram(program, live2) {
  const state2 = { ...live2 }, entries2 = [];
  for (let frame = 0; frame < 2; frame++) {
    for (let pc = 0; pc < CYCLES; pc++) {
      if (frame && pc % SEGMENT === 0) entries2.push({ ...state2 });
      eramCycle(state2, program[pc] >>> 23 & 31, pc);
    }
  }
  return entries2;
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
      defussEspCompile(memory, address2, tick2) {
        const desc = new Uint32Array(memory.buffer, address2, 50);
        let chips = live2.get(memory);
        if (!chips) {
          chips = /* @__PURE__ */ new Map();
          live2.set(memory, chips);
        }
        const key = desc[32], previous = chips.get(key);
        const first = new Uint32Array(memory.buffer, desc[7], CYCLES);
        const second = new Uint32Array(memory.buffer, desc[19], CYCLES);
        const edits2 = new Uint8Array(memory.buffer, desc[48], 2 * CYCLES), liveFlags = new Uint8Array(2 * CYCLES);
        for (let i = 0; i < 2 * CYCLES; i++) liveFlags[i] = desktop || edits2[i] ? 1 : 0;
        const signature = new Uint32Array(4 * CYCLES);
        for (let i = 0; i < CYCLES; i++) {
          signature[i] = signatureWord(first[i], liveFlags[i]);
          signature[CYCLES + i] = signatureWord(second[i], liveFlags[CYCLES + i]);
          signature[2 * CYCLES + i] = liveFlags[i];
          signature[3 * CYCLES + i] = liveFlags[CYCLES + i];
        }
        const publish = (run2) => {
          new Uint8Array(memory.buffer, desc[49], 2 * CYCLES).set(run2 ? liveFlags : liveFlags.fill(1));
          return run2;
        };
        if (previous && signature.every((v, i) => v === previous.signature[i])) {
          cacheHits++;
          return publish(previous.run);
        }
        const start = performance.now(), segments = [];
        const entries2 = desc[31] ? predictEram(second, readEramControl(memory, eramAddresses(desc))) : [];
        for (let offset = 0; offset < CYCLES; offset += SEGMENT) {
          const entry = entries2[offset / SEGMENT];
          const words = new Uint32Array(4 * SEGMENT + 4);
          for (let q = 0; q < 4; q++) words.set(signature.subarray(q * CYCLES + offset, q * CYCLES + offset + SEGMENT), q * SEGMENT);
          if (entry) words.set([+entry.activeNext, entry.activeNext ? entry.start : 0, +entry.activeCurrent, entry.activeCurrent ? entry.commit : 0], 4 * SEGMENT);
          const old = previous?.segments[offset / SEGMENT];
          if (old && words.every((word, i) => word === old.signature[i])) {
            segments.push(old);
            continue;
          }
          const result = compile(memory, desc, tick2, offset, offset + SEGMENT, entry, desktop ? void 0 : liveFlags);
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
          const next = acc.pool.find((x) => x !== acc.history[(slot + 1) % 3] && x !== acc.history[(slot + 2) % 3]);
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
          for (let i = 0; i < 3; i++) store(a.histAt + 4 * i, a.history[i]);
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
  for (let i = 0; i < links; i++) {
    const name = [..."f" + i].map((c) => c.charCodeAt(0));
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
  const n = k.tmp32(), lower2 = k.tmp32(), mod = k.tmp32();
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
  f.set(lower2);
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
  f.get(lower2);
  f.op(I32_LT_U, IF2, VOID2);
  f.get(out);
  f.get(mod);
  f.op(I32_ADD);
  f.set(out);
  f.op(END2);
  f.get(out);
  f.get(lower2);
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
function inMemory2(k, ea) {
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
function addSubCmp(k, code, d, operand2) {
  const f = k.f, acc = d ? k.b : k.a, res = k.tmp64(), out = k.tmp64();
  f.get(acc);
  operand2();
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
  inMemory2(k, ea);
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
      inMemory2(k, ea);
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
    lf: w(26),
    stale: w(28),
    wrote: w(29),
    dsp: w(30)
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
      const words = list.reduce((n, i) => n + i.words, 0), next = s + words, last = list[list.length - 1];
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
function lowerRegion(view, d, blocks, links, id, backedge) {
  const lo = Math.min(...blocks.map((b) => b.start)), hi = Math.max(...blocks.map((b) => b.next));
  const k = new Block(d, view, lo, hi - lo), f = k.f, n = blocks.length, BUDGET = 0;
  if (backedge) k.backedgeHook = links.length;
  const selfModified = f.local(I32), la1 = f.local(I32), stop = f.local(I32), verified = f.local(I32);
  f.op(BLOCK, VOID2, BLOCK, VOID2, LOOP, VOID2);
  for (let i = 0; i < n; i++) f.op(BLOCK, VOID2);
  for (let i = 0; i < n; i++) {
    const { start, variant } = blocks[i];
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
    f.op(BR_IF, i);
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
    const words = list.flatMap((i) => i.ext === void 0 ? [i.op] : [i.op, i.ext]);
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
      const i = list[j], here = at;
      at += i.words;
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
      if (i.jump >= 9 && i.jump <= 11) {
        transferOp(k, i.jump, i.op);
        continue;
      }
      if (i.jump >= 18 && i.jump <= 27) {
        if (!(i.jump < 22 ? displacementMove(k, i.jump, i.op, i.ext, exitBefore, selfModified) : immediateAlu(k, i.jump, i.op, i.ext)))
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
      if (i.jump === 16 || i.jump === 17) {
        const r = shiftOp(k, i.jump === 16, i.op & 1, i.op >> 7 & 1, i.op >> 1 & 63);
        if (!r) throw new Refused(b, j);
        f.get(r.value);
        f.set(r.d ? k.b : k.a);
        k.writes[r.d ? "b" : "a"] = true;
        continue;
      }
      if (i.jump === 5 && i.op >> 9 & 1 && k.backedgeHook >= 0 && j === list.length - 1) {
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
      if (i.jump) {
        if (j !== list.length - 1 || !jumpOp(k, i.jump, i.op, i.ext, here, i.words)) throw new Refused(b, j);
        jumped = true;
        continue;
      }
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
  for (const i of k.writes.r) out.store(STORE32, d.r + 4 * i, r[i]);
  for (const i of k.writes.n) out.store(STORE32, d.n + 4 * i, n[i]);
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
  const x = out.local(I64);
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
  out.get(1);
  out.set(k.done);
  out.insertAt = out.bytes.length;
  out.inserted = k.f.bytes;
  storeRegisters(out, k, d);
  out.store(STORE32, d.pc, k.pcOut);
  links.forEach((target, i) => {
    out.get(k.pcOut);
    out.i32(target);
    out.op(I32_EQ);
    out.get(k.pcOut);
    out.get(la1);
    out.op(I32_NE, I32_AND, IF2, VOID2);
    out.get(0);
    out.get(k.done);
    out.bytes.push(RETURN_CALL);
    unsigned32(out.bytes, i);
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
        for (const i of b.list) {
          if (!(b.variant && at === b.start)) code.push([at, { op: i.op, ext: i.ext }]);
          at += i.words;
        }
      }
      return { fn, starts: blocks.map((b) => b.start), links, code };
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
    region.links.forEach((target, i) => {
      imports["f" + i] = byEntry.get(target).run;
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
      const x = k - delay + p / PHASES;
      const window2 = 0.42 - 0.5 * Math.cos(2 * Math.PI * k / (TAPS - 1)) + 0.08 * Math.cos(4 * Math.PI * k / (TAPS - 1));
      const weight = window2 * (x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x));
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
            let at = 0, phase2 = this.phase, cursor = this.cursor;
            for (let i = 0; i < n; i++) {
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
              left[offset + i] = l;
              right[offset + i] = r;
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
async function describeFirmware(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== 524288) throw new Error("Expected a 512 KiB JL8000 or Virus B flash image");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
  const sha256 = Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("");
  return { ...FIRMWARE[sha256], sha256 };
}
async function identifyFirmware(bytes) {
  const { model: model2, sha256 } = await describeFirmware(bytes);
  if (!model2) throw new Error(`Unrecognized firmware revision (${sha256.slice(0, 12)}). See the supported firmware table.`);
  return model2;
}
async function openDevice(model2, firmware2, outputRate, assets, mode = "jit", realtime = false, allowUnverified = false) {
  if (model2 === "nord2x") throw new Error("Nord Lead 2X has no qualified JIT backend in this release");
  if (mode !== "jit" && mode !== "interpreter" && !(model2 === "jp8000" && mode === "desktop-jit")) throw new RangeError("Unsupported execution mode");
  if (!Number.isSafeInteger(outputRate) || outputRate < 8e3 || outputRate > 192e3) throw new RangeError("Unsupported output rate");
  const owned2 = new Uint8Array(firmware2);
  const known = await describeFirmware(owned2);
  if (!known.model && !allowUnverified) throw new Error(`Unrecognized firmware revision (${known.sha256.slice(0, 12)}). See the supported firmware table, or set allowUnverifiedFirmware for a rebuilt image.`);
  if (known.model && known.model !== model2) throw new Error("Firmware belongs to a different instrument");
  const def = devices[model2];
  const [factory, wasmBinary] = await Promise.all([
    import(new URL(`${def.name}_engine.mjs`, assets).href),
    readWasm(new URL(`${def.name}_engine.wasm`, assets))
  ]);
  const esp = model2 === "jp8000" && mode !== "interpreter" ? createEspJit(mode === "desktop-jit" ? "desktop" : "cycle") : void 0;
  const dsp = model2 === "virus-b" && mode === "jit" ? createDspJit({ realtime }) : void 0;
  const mod = await factory.default({ wasmBinary, noInitialRun: true, print() {
  }, printErr() {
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
      const code2 = mod._gmr_process(handle, 0, pcmAt, count, midiAt, pending, outAt, outCapacity, outSizeAt);
      if (code2 !== 0) throw new Error(`Device render failed (${code2})`);
      const sent = new DataView(mod.HEAPU8.buffer).getUint32(outSizeAt, true);
      if (sent) {
        outChunks.push(mod.HEAPU8.slice(outAt, outAt + sent));
        outBytes += sent;
        while (outBytes > 1024 * 1024) {
          const old = outChunks.shift();
          outBytes -= old.length;
          outDropped += old.length;
        }
      }
      pending = 0;
      nativeFrames += count;
      if (!outView || outView.buffer !== mod.HEAPF32.buffer) outView = new Float32Array(mod.HEAPF32.buffer, pcmAt, 4096);
      return outView;
    };
    var pull = pull2;
    const rom = alloc(owned2.length);
    mod.HEAPU8.set(owned2, rom);
    const code = mod._gmr_load_rom(handle, rom, owned2.length);
    mod._free(rom);
    pointers.pop();
    if (code !== 0 || !mod._gmr_is_valid(handle)) throw new Error(`Device boot failed (${code})`);
    const nativeRate = mod._gmr_get_samplerate(handle);
    const rate = new RateConverter(nativeRate, outputRate);
    const midiCapacity = 1024 * 1024;
    const midiAt = alloc(midiCapacity), pcmAt = alloc(2048 * 2 * 4);
    const outCapacity = 64 * 1024, outAt = alloc(outCapacity), outSizeAt = alloc(4);
    const outChunks = [];
    let outBytes = 0, outDropped = 0;
    let pending = 0, nativeFrames = 0, outView;
    return {
      midi(packet) {
        if (closed) throw new Error("Device closed");
        if (packet.byteLength > midiCapacity - pending) throw new RangeError("Native MIDI queue full");
        mod.HEAPU8.set(packet, midiAt + pending);
        pending += packet.byteLength;
      },
      takeMidiOut() {
        if (outChunks.length === 1) {
          outBytes = 0;
          return outChunks.pop();
        }
        const bytes = new Uint8Array(outBytes);
        let at = 0;
        for (const chunk of outChunks) {
          bytes.set(chunk, at);
          at += chunk.length;
        }
        outChunks.length = 0;
        outBytes = 0;
        return bytes;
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
          midiOutDroppedBytes: outDropped,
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
var devices, FREE_JP8000_SHA256, FREE_VIRUS_B_SHA256, FIRMWARE;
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
    FREE_JP8000_SHA256 = "b24e3e3c7e38c814ce9a2114e2f5564233fe838e6963791b5a8b9697ad3b7a26";
    FREE_VIRUS_B_SHA256 = "39c3c847c58dcc02719bfb8589de782d6f9b183eb1705ee6d80c960896013e0a";
    FIRMWARE = {
      [devices.jp8000.hash]: { model: "jp8000", variant: "Original vendor JL8000 v1.05" },
      [devices["virus-b"].hash]: { model: "virus-b", variant: "Access Virus B" },
      [FREE_JP8000_SHA256]: { model: "jp8000", variant: "OSS JL8000 free" },
      [FREE_VIRUS_B_SHA256]: { model: "virus-b", variant: "OSS Vaccine B free" }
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
        const synth = new _OfflineVaSynth(await openDevice(model2, firmware2, sampleRate, assetURL(options.assetBase), mode, false, options.allowUnverifiedFirmware === true), preroll, sampleRate);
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

// src/firmware-host.ts
var firmware_host_exports = {};
__export(firmware_host_exports, {
  FIRMWARE: () => FIRMWARE,
  FREE_JP8000_SHA256: () => FREE_JP8000_SHA256,
  FREE_VIRUS_B_SHA256: () => FREE_VIRUS_B_SHA256,
  OfflineVaSynth: () => OfflineVaSynth,
  VaSynth: () => VaSynth,
  describeFirmware: () => describeFirmware,
  identifyFirmware: () => identifyFirmware
});
var init_firmware_host = __esm({
  "src/firmware-host.ts"() {
    "use strict";
    init_transport();
    init_device();
  }
});

// node_modules/defuss-shadcn/dist/components/core.js
var __defProp2 = Object.defineProperty;
var __returnValue = (v) => v;
function __exportSetter(name, newValue) {
  this[name] = __returnValue.bind(null, newValue);
}
var __export2 = (target, all) => {
  for (var name in all)
    __defProp2(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true,
      set: __exportSetter.bind(all, name)
    });
};
var exports_dist = {};
__export2(exports_dist, {
  CAPTURE_ONLY_EVENTS: () => CAPTURE_ONLY_EVENTS,
  CLASS_ATTRIBUTE_NAME: () => CLASS_ATTRIBUTE_NAME,
  COMMENT_TYPE: () => COMMENT_TYPE,
  DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE: () => DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE,
  DEFAULT_TRANSITION_CONFIG: () => DEFAULT_TRANSITION_CONFIG,
  FROM_DOM_MARKER: () => FROM_DOM_MARKER,
  REF_ATTRIBUTE_NAME: () => REF_ATTRIBUTE_NAME,
  XLINK_ATTRIBUTE_NAME: () => XLINK_ATTRIBUTE_NAME,
  XMLNS_ATTRIBUTE_NAME: () => XMLNS_ATTRIBUTE_NAME,
  applyStyles: () => applyStyles,
  areDomNodesEqual: () => areDomNodesEqual,
  clearDelegatedEvents: () => clearDelegatedEvents,
  clearDelegatedEventsDeep: () => clearDelegatedEventsDeep,
  domNodeToVNode: () => domNodeToVNode,
  getMimeType: () => getMimeType,
  getRegisteredEventKeys: () => getRegisteredEventKeys,
  getRegisteredEventTypes: () => getRegisteredEventTypes,
  getRenderer: () => getRenderer,
  getTransitionStyles: () => getTransitionStyles,
  handleLifecycleEventsForOnMount: () => handleLifecycleEventsForOnMount,
  htmlStringToVNodes: () => htmlStringToVNodes,
  isCommentVNode: () => isCommentVNode,
  isHTML: () => isHTML,
  isMarkup: () => isMarkup,
  isSVG: () => isSVG,
  morph: () => morph,
  nsMap: () => nsMap,
  observeUnmount: () => observeUnmount,
  onClearDelegatedEvents: () => onClearDelegatedEvents,
  parseDOM: () => parseDOM,
  parseEventPropName: () => parseEventPropName,
  performTransition: () => performTransition,
  queueCallback: () => queueCallback,
  registerDelegatedEvent: () => registerDelegatedEvent,
  removeDelegatedEvent: () => removeDelegatedEvent,
  removeDelegatedEventByKey: () => removeDelegatedEventByKey,
  renderMarkup: () => renderMarkup,
  replaceDomWithVdom: () => replaceDomWithVdom,
  resolveGlobals: () => resolveGlobals,
  updateDomWithVdom: () => updateDomWithVdom
});
var queueCallback = (cb) => (...args) => queueMicrotask(() => cb(...args));
var CAPTURE_ONLY_EVENTS = /* @__PURE__ */ new Set([
  "focus",
  "blur",
  "scroll",
  "mouseenter",
  "mouseleave"
]);
var elementHandlerMap = /* @__PURE__ */ new WeakMap();
var slotListeners = /* @__PURE__ */ new WeakMap();
var activeDispatches = /* @__PURE__ */ new WeakMap();
var parseEventPropName = (propName) => {
  if (!propName.startsWith("on"))
    return null;
  const raw = propName.slice(2);
  if (!raw)
    return null;
  const lower2 = raw.toLowerCase();
  const isCapture = lower2.endsWith("capture");
  const eventType = isCapture ? lower2.slice(0, -"capture".length) : lower2;
  if (!eventType)
    return null;
  return { eventType, capture: isCapture };
};
var getOrCreateElementHandlers = (el2) => {
  const existing2 = elementHandlerMap.get(el2);
  if (existing2)
    return existing2;
  const created = /* @__PURE__ */ new Map();
  elementHandlerMap.set(el2, created);
  return created;
};
var runSlot = (target, eventType, phase2, event) => {
  const handler = elementHandlerMap.get(target)?.get(eventType)?.[phase2];
  if (!handler)
    return;
  const dispatchKey = `${eventType}:${phase2}`;
  let active2 = activeDispatches.get(target);
  if (active2?.has(dispatchKey))
    return;
  if (!active2) {
    active2 = /* @__PURE__ */ new Set();
    activeDispatches.set(target, active2);
  }
  active2.add(dispatchKey);
  try {
    handler.call(target, event);
  } finally {
    active2.delete(dispatchKey);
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
    const set2 = entry[setKey] ??= /* @__PURE__ */ new Set();
    if (!set2.has(handler)) {
      set2.add(handler);
      element.addEventListener(eventType, handler, capture);
    }
  } else {
    setSlot(element, eventType, phase2, entry, handler);
  }
};
var isEntryEmpty = (entry) => !entry.capture && !entry.bubble && (!entry.captureSet || entry.captureSet.size === 0) && (!entry.bubbleSet || entry.bubbleSet.size === 0);
var removeDelegatedEvent = (target, eventType, handler, _options = {}) => {
  const byEvent = elementHandlerMap.get(target);
  if (!byEvent)
    return;
  const entry = byEvent.get(eventType);
  if (!entry)
    return;
  if (handler) {
    for (const phase2 of ["capture", "bubble"]) {
      const set2 = phase2 === "capture" ? entry.captureSet : entry.bubbleSet;
      if (set2?.delete(handler))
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
  for (const hook of clearHooks)
    hook(target);
};
var clearDelegatedEventsDeep = (root) => {
  clearDelegatedEvents(root);
  const doc = root.ownerDocument;
  if (!doc)
    return;
  const walker = doc.createTreeWalker(root, 1);
  let node = walker.nextNode();
  while (node) {
    clearDelegatedEvents(node);
    node = walker.nextNode();
  }
};
var getRegisteredEventTypes = (element) => {
  const byEvent = elementHandlerMap.get(element);
  if (!byEvent)
    return /* @__PURE__ */ new Set();
  return new Set(byEvent.keys());
};
var getRegisteredEventKeys = (element) => {
  const byEvent = elementHandlerMap.get(element);
  if (!byEvent)
    return /* @__PURE__ */ new Set();
  const keys2 = /* @__PURE__ */ new Set();
  for (const [eventType, entry] of byEvent) {
    if (entry.bubble || entry.bubbleSet?.size)
      keys2.add(`${eventType}:bubble`);
    if (entry.capture || entry.captureSet?.size)
      keys2.add(`${eventType}:capture`);
  }
  return keys2;
};
var removeDelegatedEventByKey = (element, eventType, phase2) => {
  const byEvent = elementHandlerMap.get(element);
  if (!byEvent)
    return;
  const entry = byEvent.get(eventType);
  if (!entry)
    return;
  clearPhase(element, eventType, entry, phase2);
  if (isEntryEmpty(entry))
    byEvent.delete(eventType);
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
  if (!doc.documentElement)
    return false;
  return doc.documentElement.nodeName.toLowerCase() === "svg";
}
function isHTML(input2, Parser) {
  const doc = parseDOM(input2, "text/html", Parser);
  return doc.documentElement.querySelectorAll("*").length > 2;
}
var isMarkup = (input2, Parser) => input2.indexOf("<") > -1 && input2.indexOf(">") > -1 && (isHTML(input2, Parser) || isSVG(input2, Parser));
function renderMarkup(markup, Parser, doc) {
  const parsed = doc ? doc : parseDOM(markup, getMimeType(markup, Parser), Parser);
  if (parsed.body)
    return Array.from(parsed.body.childNodes);
  return parsed.documentElement ? [parsed.documentElement] : [];
}
function getMimeType(input2, Parser) {
  if (isSVG(input2, Parser)) {
    return "image/svg+xml";
  }
  return "text/html";
}
function domNodeToVNode(node) {
  if (node.nodeType === 3) {
    return node.textContent || "";
  }
  if (node.nodeType === 1) {
    const element = node;
    const attributes = {};
    for (let i = 0; i < element.attributes.length; i++) {
      const attr = element.attributes[i];
      attributes[attr.name] = domAttributeToVNodeValue(attr);
    }
    const children = [];
    for (let i = 0; i < element.childNodes.length; i++) {
      const childVNode = domNodeToVNode(element.childNodes[i]);
      children.push(childVNode);
    }
    return {
      type: element.tagName.toLowerCase(),
      attributes: { ...attributes, [FROM_DOM_MARKER]: true },
      children
    };
  }
  if (node.nodeType === 8) {
    return { type: COMMENT_TYPE, value: node.nodeValue ?? "" };
  }
  return "";
}
var DOCUMENT_START = /^\s*(?:<!--[\s\S]*?-->\s*)*<(?:!doctype|html|head|body)[\s>/]/i;
function htmlStringToVNodes(html, Parser) {
  const parser = new Parser();
  const doc = parser.parseFromString(DOCUMENT_START.test(html) ? html : `<body>${html}`, "text/html");
  const vNodes = [];
  for (let i = 0; i < doc.body.childNodes.length; i++) {
    const vnode = domNodeToVNode(doc.body.childNodes[i]);
    if (vnode !== "") {
      vNodes.push(vnode);
    }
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
    throw new Error("Invalid arguments. Ensure domNode and onUnmount are valid.");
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
var handleLifecycleEventsForOnMount = (newEl) => {
  if (typeof newEl?.$onMount === "function") {
    newEl.$onMount(newEl);
    newEl.$onMount = null;
  }
  if (typeof newEl?.$onUnmount === "function") {
    observeUnmount(newEl, newEl.$onUnmount);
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
      try {
        if (typeof virtualNode === "function" && virtualNode.constructor.name === "AsyncFunction") {
          newEl = document2.createElement("div");
        } else if (typeof virtualNode === "object" && virtualNode !== null && "type" in virtualNode) {
          const vNode = virtualNode;
          if (typeof vNode.type === "function") {
            newEl = document2.createElement("div");
            newEl.innerText = `FATAL ERROR: ${vNode.type._error}`;
          } else if (typeof vNode.type === "string" && vNode.type.toUpperCase() === "SVG" || parentDomElement && renderer.hasSvgNamespace(parentDomElement, typeof vNode.type === "string" ? vNode.type.toUpperCase() : "")) {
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
            renderer.createChildElements(vNode.children, newEl);
          }
        } else {
          if (typeof virtualNode === "string" || typeof virtualNode === "number") {
            newEl = document2.createElement(String(virtualNode));
          }
        }
        if (newEl && parentDomElement) {
          parentDomElement.appendChild(newEl);
          handleLifecycleEventsForOnMount(newEl);
        }
      } catch (e) {
        console.error("Fatal error! Error happend while rendering the VDOM!", e, virtualNode);
        throw e;
      }
      return newEl;
    },
    createTextNode: (text2, domElement) => {
      const node = document2.createTextNode(text2.toString());
      if (domElement) {
        domElement.appendChild(node);
      }
      return node;
    },
    createChildElements: (virtualChildren, domElement) => {
      const children = [];
      for (let i = 0; i < virtualChildren.length; i++) {
        const virtualChild = virtualChildren[i];
        if (typeof virtualChild === "boolean") {
          continue;
        }
        if (virtualChild === null || typeof virtualChild !== "object" && typeof virtualChild !== "function") {
          children.push(renderer.createTextNode((typeof virtualChild === "undefined" || virtualChild === null ? "" : virtualChild).toString(), domElement));
        } else {
          children.push(renderer.createElement(virtualChild, domElement));
        }
      }
      return children;
    },
    setAttribute: (name, value, domElement) => {
      if (typeof value === "undefined")
        return;
      if (name === DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE)
        return;
      if (name === "key") {
        domElement._defussKey = String(value);
        return;
      }
      if (name === REF_ATTRIBUTE_NAME && typeof value !== "function") {
        const ref = value;
        ref.current = domElement;
        domElement._defussRef = value;
        domElement.$onUnmount = queueCallback(() => {
        });
        if (domElement.parentNode) {
          observeUnmount(domElement, domElement.$onUnmount);
        } else {
          queueMicrotask(() => {
            if (domElement.parentNode) {
              observeUnmount(domElement, domElement.$onUnmount);
            }
          });
        }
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
          if (domElement.$onUnmount) {
            const existingUnmount = domElement.$onUnmount;
            domElement.$onUnmount = () => {
              existingUnmount();
              value();
            };
          } else {
            domElement.$onUnmount = queueCallback(value);
          }
          return;
        }
        registerDelegatedEvent(domElement, eventType, value, { capture });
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
        domElement.setAttributeNS(namespace, ns === XLINK_ATTRIBUTE_NAME || ns === XMLNS_ATTRIBUTE_NAME ? `${ns}:${attrName}` : name, String(value));
      } else if (name === "style" && typeof value !== "string") {
        const styleObj = value;
        for (const prop of Object.keys(styleObj)) {
          domElement.style[prop] = String(styleObj[prop]);
        }
      } else if (typeof value === "boolean") {
        domElement[name] = value;
        if (value) {
          domElement.setAttribute(name, "");
        } else {
          domElement.removeAttribute(name);
        }
      } else if ((name === "value" || name === "checked" || name === "selectedIndex") && (domElement.nodeName === "INPUT" || domElement.nodeName === "TEXTAREA" || domElement.nodeName === "SELECT")) {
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
      for (let i = 0; i < attrNames.length; i++) {
        renderer.setAttribute(attrNames[i], virtualNode.attributes[attrNames[i]], domElement);
      }
    }
  };
  return renderer;
};
var areDomNodesEqual = (oldNode, newNode) => {
  if (oldNode === newNode)
    return true;
  if (oldNode.nodeType !== newNode.nodeType)
    return false;
  if (oldNode.nodeType === 1) {
    const oldElement = oldNode;
    const newElement = newNode;
    if (oldElement.tagName !== newElement.tagName)
      return false;
    const oldAttrs = oldElement.attributes;
    const newAttrs = newElement.attributes;
    if (oldAttrs.length !== newAttrs.length)
      return false;
    for (let i = 0; i < oldAttrs.length; i++) {
      const oldAttr = oldAttrs[i];
      const newAttrValue = newElement.getAttribute(oldAttr.name);
      if (oldAttr.value !== newAttrValue)
        return false;
    }
  }
  if (oldNode.nodeType === 3 || oldNode.nodeType === 8) {
    if (oldNode.nodeValue !== newNode.nodeValue)
      return false;
  }
  return true;
};
function isTextLike(value) {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
function isVNode(value) {
  return Boolean(value && typeof value === "object" && "type" in value);
}
function toValidChild(child, lenient = false) {
  if (child == null)
    return child;
  if (isTextLike(child))
    return child;
  if (isVNode(child))
    return child;
  if (lenient && child && typeof child === "object" && "attributes" in child)
    return child;
  return;
}
function normalizeChildren(input2, lenient = false) {
  const raw = [];
  const pushChild = (child) => {
    if (Array.isArray(child)) {
      child.forEach(pushChild);
      return;
    }
    const valid2 = toValidChild(child, lenient);
    if (typeof valid2 === "undefined")
      return;
    if (isVNode(valid2) && (valid2.type === "fragment" || valid2.type === "Fragment")) {
      const nested = Array.isArray(valid2.children) ? valid2.children : [];
      nested.forEach(pushChild);
      return;
    }
    if (valid2 === null || typeof valid2 === "undefined" || typeof valid2 === "boolean")
      return;
    raw.push(valid2);
  };
  pushChild(input2);
  const fused = [];
  let buffer = null;
  const flush = () => {
    if (buffer !== null && buffer.length > 0)
      fused.push(buffer);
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
  if (!child || typeof child !== "object")
    return null;
  const key = child.attributes?.key;
  if (typeof key === "string" || typeof key === "number")
    return `k:${String(key)}`;
  const id = child.attributes?.id;
  if (typeof id === "string" && id.length > 0)
    return `id:${id}`;
  return null;
}
function describePatchItem(child) {
  if (child && typeof child === "object") {
    return `<${typeof child.type === "string" ? child.type : "component"}>`;
  }
  return "plain text";
}
function getDomMatchKeys(node) {
  if (node.nodeType !== 1)
    return [];
  const el2 = node;
  const keys2 = [];
  const internalKey = el2._defussKey;
  if (internalKey)
    keys2.push(`k:${internalKey}`);
  const attrKey = el2.getAttribute("key");
  if (attrKey)
    keys2.push(`k:${attrKey}`);
  const id = el2.id;
  if (id)
    keys2.push(`id:${id}`);
  return keys2;
}
function areNodeAndChildMatching(domNode, child) {
  if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") {
    return domNode.nodeType === 3;
  }
  if (isCommentVNode(child))
    return domNode.nodeType === 8;
  if (child && typeof child === "object") {
    if (domNode.nodeType !== 1)
      return false;
    const el2 = domNode;
    const oldTag = el2.tagName.toLowerCase();
    const newTag = typeof child.type === "string" ? child.type.toLowerCase() : "";
    if (!newTag || oldTag !== newTag)
      return false;
    return true;
  }
  return false;
}
function createDomFromChild(child, globals) {
  const renderer = getRenderer(globals.window.document);
  if (child == null)
    return;
  if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") {
    return [globals.window.document.createTextNode(String(child))];
  }
  const created = renderer.createElementOrElements(child);
  if (!created)
    return;
  const nodes = Array.isArray(created) ? created : [created];
  return nodes.filter(Boolean);
}
function shouldPreserveFormStateAttribute(el2, attrName, vnode) {
  const tag = el2.tagName.toLowerCase();
  const hasExplicit = Object.hasOwn(vnode.attributes ?? {}, attrName);
  if (hasExplicit)
    return false;
  if (tag === "input")
    return attrName === "value" || attrName === "checked";
  if (tag === "textarea")
    return attrName === "value";
  if (tag === "select")
    return attrName === "value";
  return false;
}
function patchElementInPlace(el2, vnode, globals, mergeAttributes = false) {
  const renderer = getRenderer(globals.window.document);
  const existingAttrs = mergeAttributes ? [] : Array.from(el2.attributes);
  const nextAttrs = vnode.attributes ?? {};
  for (const attr of existingAttrs) {
    const { name } = attr;
    if (name === "key")
      continue;
    if (name.startsWith("on"))
      continue;
    if (name === "class" && (Object.hasOwn(nextAttrs, "class") || Object.hasOwn(nextAttrs, "className"))) {
      continue;
    }
    if (!Object.hasOwn(nextAttrs, name)) {
      if (shouldPreserveFormStateAttribute(el2, name, vnode))
        continue;
      el2.removeAttribute(name);
    }
  }
  const preserveDelegatedHandlers = mergeAttributes || Boolean(nextAttrs[FROM_DOM_MARKER]);
  if (!preserveDelegatedHandlers) {
    const registeredKeys = getRegisteredEventKeys(el2);
    const nextEventKeys = /* @__PURE__ */ new Set();
    for (const propName of Object.keys(nextAttrs)) {
      const parsed = parseEventPropName(propName);
      if (parsed) {
        const phase2 = parsed.capture ? "capture" : "bubble";
        nextEventKeys.add(`${parsed.eventType}:${phase2}`);
      }
    }
    for (const key of registeredKeys) {
      if (!nextEventKeys.has(key)) {
        const [eventType, phase2] = key.split(":");
        removeDelegatedEventByKey(el2, eventType, phase2);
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
    if (isActive && !isControlled)
      return;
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
    const text2 = String(child);
    if (domNode.nodeType === 3) {
      if (domNode.nodeValue !== text2)
        domNode.nodeValue = text2;
      return domNode;
    }
    const next = globals.window.document.createTextNode(text2);
    replaceNode(domNode, next);
    return next;
  }
  if (isCommentVNode(child)) {
    const data = child.value ?? "";
    if (domNode.nodeType === 8) {
      if (domNode.nodeValue !== data)
        domNode.nodeValue = data;
      return domNode;
    }
    const next = globals.window.document.createComment(data);
    replaceNode(domNode, next);
    return next;
  }
  if (child && typeof child === "object") {
    const newType = typeof child.type === "string" ? child.type : null;
    if (!newType)
      return domNode;
    if (domNode.nodeType !== 1) {
      const created = createDomFromChild(child, globals);
      const first = Array.isArray(created) ? created[0] : created;
      if (!first)
        return null;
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
      if (!first)
        return null;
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
  if (globals)
    return globals;
  const win = el2?.ownerDocument?.defaultView ?? globalThis;
  return { window: win };
};
function isAncestorRendering(el2) {
  let current2 = el2.parentElement;
  while (current2) {
    if (renderingNodes.has(current2))
      return true;
    current2 = current2.parentElement;
  }
  return false;
}
function flushPendingMorphs() {
  if (pendingMorphs.size === 0)
    return;
  const snapshot2 = [...pendingMorphs.entries()];
  pendingMorphs.clear();
  for (const [el2, { vdom, globals, mode }] of snapshot2) {
    if (!el2.isConnected)
      continue;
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
      if (!keyedPool.has(k))
        keyedPool.set(k, node);
    }
  }
  for (const item of patchItems) {
    if (typeof item === "string" && item.trim() === "")
      continue;
    if (isCommentVNode(item))
      continue;
    const key = getVNodeMatchKey(item);
    if (!key) {
      throw new Error(`morph diff: patch items must be elements with a key or id attribute (got ${describePatchItem(item)})`);
    }
    const match = keyedPool.get(key);
    if (match) {
      const patchItem = item && typeof item === "object" && !item.type ? { ...item, type: match.tagName.toLowerCase() } : item;
      morphNode(match, patchItem, globals, true);
      continue;
    }
    if (!item?.type) {
      throw new Error(`morph diff: new (unmatched) patch items must declare a tag (type), got key/id "${key}"`);
    }
    const created = createDomFromChild(item, globals) ?? [];
    for (const node of created) {
      targetRoot.appendChild(node);
      handleLifecycleEventsForOnMount(node);
    }
  }
}
function morphDomDirect(parentElement, newVDOM, globals, mode = "replace") {
  const el2 = parentElement;
  const isCustomElement = el2.tagName.includes("-");
  const targetRoot = el2.shadowRoot && !isCustomElement ? el2.shadowRoot : parentElement;
  const nextChildren = normalizeChildren(newVDOM, mode === "diff");
  if (mode === "diff") {
    morphDiff(targetRoot, nextChildren, globals);
    return;
  }
  const existing2 = Array.from(targetRoot.childNodes);
  const keyedPool = /* @__PURE__ */ new Map();
  const nodeKeys = /* @__PURE__ */ new WeakMap();
  const unkeyedPool = [];
  for (const node of existing2) {
    const keys2 = getDomMatchKeys(node);
    if (keys2.length > 0) {
      nodeKeys.set(node, keys2);
      let addedToKeyedPool = false;
      for (const k of keys2) {
        if (!keyedPool.has(k)) {
          keyedPool.set(k, node);
          addedToKeyedPool = true;
        }
      }
      if (!addedToKeyedPool) {
        unkeyedPool.push(node);
      }
    } else {
      unkeyedPool.push(node);
    }
  }
  const consumeKeyedNode = (node) => {
    const keys2 = nodeKeys.get(node) ?? [];
    for (const k of keys2)
      keyedPool.delete(k);
  };
  const takeUnkeyedMatch = (child) => {
    for (let i = 0; i < unkeyedPool.length; i++) {
      const candidate = unkeyedPool[i];
      if (areNodeAndChildMatching(candidate, child)) {
        unkeyedPool.splice(i, 1);
        return candidate;
      }
    }
    return;
  };
  let domIndex = 0;
  for (const child of nextChildren) {
    const key = getVNodeMatchKey(child);
    let match;
    if (key) {
      match = keyedPool.get(key);
      if (match)
        consumeKeyedNode(match);
    } else {
      match = takeUnkeyedMatch(child);
    }
    const anchor = targetRoot.childNodes[domIndex] ?? null;
    if (match) {
      if (match !== anchor) {
        targetRoot.insertBefore(match, anchor);
      }
      morphNode(match, child, globals);
      domIndex++;
      continue;
    }
    const created = createDomFromChild(child, globals);
    if (!created || Array.isArray(created) && created.length === 0)
      continue;
    const nodes = Array.isArray(created) ? created : [created];
    for (const node of nodes) {
      targetRoot.insertBefore(node, anchor);
      handleLifecycleEventsForOnMount(node);
      domIndex++;
    }
  }
  const remaining = /* @__PURE__ */ new Set();
  for (const node of unkeyedPool)
    remaining.add(node);
  for (const node of keyedPool.values())
    remaining.add(node);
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
    parentElement.removeChild(parentElement.firstChild);
  }
  const renderer = getRenderer(resolvedGlobals.window.document);
  const newDom = renderer.createElementOrElements(newVDOM);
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
  if (!doc)
    return;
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
      injectShakeKeyframes(typeof document !== "undefined" ? document : void 0);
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
var applyStyles = (el2, styles) => Object.entries(styles).forEach(([k, v]) => el2.style.setProperty(k, String(v)));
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
  const snapshot2 = element.cloneNode(true);
  const doc = element.ownerDocument;
  try {
    const rect = element.getBoundingClientRect();
    snapshot2.style.cssText = `position:absolute;top:${rect.top}px;left:${rect.left}px;width:${rect.width}px;height:${rect.height}px;opacity:1;transition:opacity ${duration}ms ${easing};z-index:1000;`;
    element.style.opacity = "0";
    element.style.transition = `opacity ${duration}ms ${easing}`;
    doc.body.appendChild(snapshot2);
    await updateCallback();
    element.offsetHeight;
    snapshot2.style.opacity = "0";
    element.style.opacity = "1";
    await wait(duration);
    doc.body.removeChild(snapshot2);
  } catch (error) {
    if (snapshot2.parentElement)
      doc.body.removeChild(snapshot2);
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
  if (delay2 > 0)
    await wait(delay2);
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
      element.offsetHeight;
    }
    applyStyles(element, styles.exit);
    element.offsetHeight;
    applyStyles(element, styles.exitActive);
    await wait(duration);
    await updateCallback();
    applyStyles(element, styles.enter);
    element.offsetHeight;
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
  const apply = (content) => updateDomWithVdom(el2, typeof content === "string" ? htmlStringToVNodes(content, win.DOMParser) : content, globals, mode);
  const transition = options.transition;
  if (transition && transition.type !== "none") {
    const config = { ...DEFAULT_TRANSITION_CONFIG, ...transition };
    const transitionTarget = config.target === "self" ? el2 : el2.parentElement;
    if (!transitionTarget) {
      apply(newContent);
      return;
    }
    const slot2 = { content: newContent };
    inflightTransitions.set(el2, slot2);
    return performTransition(transitionTarget, async () => {
      if (inflightTransitions.get(el2) === slot2)
        apply(slot2.content);
    }, config).finally(() => {
      if (inflightTransitions.get(el2) === slot2)
        inflightTransitions.delete(el2);
    });
  }
  const slot = inflightTransitions.get(el2);
  if (slot)
    slot.content = newContent;
  apply(newContent);
};
var isNode = (value) => !!value && typeof value === "object" && typeof value.nodeType === "number";
var isElement = (value) => isNode(value) && value.nodeType === 1;
var isTarget = (value) => !!value && typeof value.addEventListener === "function";
var documentOf = (value) => {
  const doc = value?.document ?? (isNode(value) ? value.nodeType === 9 ? value : value.ownerDocument : void 0) ?? globalThis.document;
  if (!doc)
    throw new Error("defuss-query: a DOM document or explicit context is required");
  return doc;
};
var elements = (items) => Array.from(items).filter(isElement);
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
    for (let i = tags.length - 1; i >= 0; i--)
      input2 = `<${tags[i]}>${input2}</${tags[i]}>`;
    let result = api.htmlStringToVNodes(`<body>${input2}</body>`, Parser);
    for (const wrapper of tags) {
      const node = result.find((item) => !!item && typeof item === "object" && item.type === wrapper);
      result = node?.children ?? [];
    }
    return result;
  }
  function render(content, context, clone2 = false) {
    requireMorph();
    if (isNode(content)) {
      if (content.nodeType === 11)
        return Array.from(content.childNodes).flatMap((node) => render(node, context, clone2));
      return [clone2 ? content.cloneNode(true) : content];
    }
    if (typeof content === "string")
      return parse(content, context).flatMap((item) => renderValue(item, context));
    if (content && typeof content === "object" && !("type" in content) && (Symbol.iterator in content || "length" in content)) {
      return Array.from(content).flatMap((item) => render(item, context, clone2));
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
    if (isElement(context) && context.namespaceURI === "http://www.w3.org/2000/svg" && vnode.type !== "svg") {
      const holder = renderer.createElement({ type: "svg" });
      return [renderer.createElement(vnode, holder)];
    }
    return [renderer.createElement(vnode)];
  }
  function remove(node) {
    requireMorph();
    if (isElement(node))
      api.clearDelegatedEventsDeep(node);
    node.parentNode?.removeChild(node);
  }
  function insert(target, content, position = "beforeend", clone2 = false) {
    requireMorph();
    const inside = position === "afterbegin" || position === "beforeend";
    const parent = inside ? isElement(target) ? rootOf(target) : target : target.parentNode;
    if (!parent)
      return [];
    const anchor = position === "afterbegin" ? parent.firstChild : position === "beforebegin" ? target : position === "afterend" ? target.nextSibling : null;
    const created = render(content, isElement(parent) || parent.nodeType === 11 ? parent : documentOf(parent), clone2);
    for (const node of created)
      if (node === parent || node.contains(parent))
        throw new DOMException("Cannot insert an ancestor into its descendant", "HierarchyRequestError");
    for (const node of created) {
      parent.insertBefore(node, anchor);
      if (isElement(node))
        api.handleLifecycleEventsForOnMount(node);
    }
    return created;
  }
  function replace(target, content, clone2 = false) {
    if (!target.parentNode)
      return [];
    const nodes = render(content, target.parentNode, clone2);
    if (nodes.includes(target)) {
      if (nodes.length === 1)
        return nodes;
      throw new TypeError("defuss-query: replacement containing its target must contain only that target");
    }
    const inserted = insert(target, nodes, "beforebegin");
    remove(target);
    return inserted;
  }
  function morph3(target, content, options) {
    requireMorph();
    const snapshot2 = (item) => isNode(item) ? item.nodeType === 11 ? Array.from(item.childNodes, (child) => api.domNodeToVNode(child)) : api.domNodeToVNode(item) : Array.isArray(item) ? item.map(snapshot2) : item;
    return api.morph(target, typeof content === "string" ? parse(content, target) : snapshot2(content), options);
  }
  function text2(target, value) {
    requireMorph();
    if (isElement(target))
      morph3(target, [value]);
    else if (target.nodeType === 3 || target.nodeType === 4)
      target.nodeValue = value;
  }
  return { create: render, insert, replace, remove, morph: morph3, text: text2 };
}
var _a;
var QUERY_VERSION = "0.2.0";
var brand = /* @__PURE__ */ Symbol.for("defuss-query.factory");
var nativeListeners = /* @__PURE__ */ new WeakMap();
var detachListeners = (target, names, handler) => {
  const entries2 = nativeListeners.get(target);
  if (!entries2)
    return;
  const kept = entries2.filter((entry) => {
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
  #walk(fn) {
    return this.#wrap(elements(this).flatMap((el2) => Array.from(fn(el2)).filter(isElement)));
  }
  #first() {
    return isElement(this[0]) ? this[0] : void 0;
  }
  get(index) {
    return index === void 0 ? Array.from(this) : this.at(index);
  }
  toArray() {
    return Array.from(this);
  }
  eq(index) {
    const item = this.at(index);
    return this.#wrap(item === void 0 ? [] : [item]);
  }
  first() {
    return this.eq(0);
  }
  last() {
    return this.eq(-1);
  }
  each(callback) {
    for (let i = 0; i < this.length; i++)
      if (callback.call(this[i], i, this[i]) === false)
        break;
    return this;
  }
  find(input2, thisArg) {
    if (typeof input2 === "function")
      return super.find(input2, thisArg);
    return this.#wrap(Array.from(this).flatMap((target) => "querySelectorAll" in target ? Array.from(target.querySelectorAll(input2)) : []));
  }
  filter(input2, thisArg) {
    return this.#wrap(super.filter(typeof input2 === "string" ? (value) => isElement(value) && value.matches(input2) : input2, thisArg));
  }
  is(selector) {
    return this.some((el2) => isElement(el2) && el2.matches(selector));
  }
  parent() {
    return this.#walk((el2) => [el2.parentElement]);
  }
  children(selector) {
    const result = this.#wrap(Array.from(this).flatMap((el2) => "children" in el2 ? Array.from(el2.children) : []));
    return selector === void 0 ? result : result.filter(selector);
  }
  closest(selector) {
    return this.#walk((el2) => [el2.closest(selector)]);
  }
  next() {
    return this.#walk((el2) => [el2.nextElementSibling]);
  }
  prev() {
    return this.#walk((el2) => [el2.previousElementSibling]);
  }
  attr(name, value) {
    if (arguments.length === 1)
      return this.#first()?.getAttribute(name);
    for (const el2 of elements(this))
      value === null ? el2.removeAttribute(name) : el2.setAttribute(name, String(value));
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
      if (el2.dataset)
        value === null ? delete el2.dataset[name] : el2.dataset[name] = String(value);
    }
    return this;
  }
  css(name, value) {
    if (typeof name === "string" && arguments.length === 1) {
      const el2 = this.#first();
      return el2 ? el2.ownerDocument.defaultView?.getComputedStyle(el2).getPropertyValue(styleName(name)) : void 0;
    }
    const entries2 = typeof name === "string" ? [[name, value]] : Object.entries(name);
    for (const el2 of elements(this))
      for (const [key, val] of entries2) {
        if (el2.style)
          val === null ? el2.style.removeProperty(styleName(key)) : el2.style.setProperty(styleName(key), String(val));
      }
    return this;
  }
  addClass(names) {
    const list = tokens(names);
    for (const el2 of elements(this))
      el2.classList.add(...list);
    return this;
  }
  removeClass(names) {
    const list = names === void 0 ? void 0 : tokens(names);
    for (const el2 of elements(this))
      list ? el2.classList.remove(...list) : el2.removeAttribute("class");
    return this;
  }
  toggleClass(names, force) {
    const list = tokens(names);
    for (const el2 of elements(this))
      for (const name of list)
        force === void 0 ? el2.classList.toggle(name) : el2.classList.toggle(name, force);
    return this;
  }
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
  form(submitter) {
    if (this.length !== 1 || !isElement(this[0]) || this[0].localName !== "form")
      throw new TypeError("defuss-query: form() requires exactly one form element");
    const form = this[0];
    const Ctor = form.ownerDocument.defaultView?.FormData;
    if (!Ctor)
      throw new Error("defuss-query: form document has no FormData");
    return new Ctor(form, submitter);
  }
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
      return Array.from(this, (el2) => isNode(el2) ? (isElement(el2) ? rootOf(el2) : el2).textContent ?? "" : "").join("");
    for (const node of this)
      if (isNode(node))
        this.#runtime.dom.text(node, value == null ? "" : String(value));
    return this;
  }
  empty() {
    return this.morph([]);
  }
  #insert(content, position, replace = false) {
    const input2 = isNode(content) && content.nodeType === 11 ? Array.from(content.childNodes) : content && typeof content === "object" && !isNode(content) && !("type" in content) && (Symbol.iterator in content || "length" in content) ? Array.from(content) : content;
    const targets = Array.from(this).filter((item) => isNode(item)).filter((node) => position === "afterbegin" || position === "beforeend" ? node.nodeType === 1 || node.nodeType === 11 : !!node.parentNode);
    return targets.flatMap((node, index) => replace ? this.#runtime.dom.replace(node, input2, index !== targets.length - 1) : this.#runtime.dom.insert(node, input2, position, index !== targets.length - 1));
  }
  append(content) {
    this.#insert(content, "beforeend");
    return this;
  }
  prepend(content) {
    this.#insert(content, "afterbegin");
    return this;
  }
  before(content) {
    this.#insert(content, "beforebegin");
    return this;
  }
  after(content) {
    this.#insert(content, "afterend");
    return this;
  }
  replaceWith(content) {
    this.#insert(content, "beforebegin", true);
    return this;
  }
  appendTo(target) {
    const selection = typeof target === "string" ? this.#runtime.api(target, documentOf(this[0])) : this.#runtime.api(target);
    return this.#wrap(selection.#insert(this, "beforeend"));
  }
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
        if (isElement(target)) {
          if (typeof this.#runtime.api.registerDelegatedEvent !== "function")
            throw new Error("defuss-query: load defuss-morph before on()");
          this.#runtime.api.onClearDelegatedEvents?.(clearListeners);
        }
        target.addEventListener(name, listener, capture);
        const entries2 = nativeListeners.get(target) ?? [];
        if (!entries2.some((entry) => entry.type === name && entry.handler === listener && entry.capture === capture))
          entries2.push({ type: name, handler: listener, capture });
        nativeListeners.set(target, entries2);
      }
    return this;
  }
  off(type, handler) {
    const names = type === void 0 ? void 0 : tokens(type);
    for (const target of this)
      detachListeners(target, names, handler);
    return this;
  }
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
      doc.readyState === "loading" ? doc.addEventListener("DOMContentLoaded", invoke, { once: true }) : queueMicrotask(invoke);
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
function debounce(fn, wait3) {
  let timer;
  let lastArgs;
  const invoke = () => {
    timer = void 0;
    const args = lastArgs;
    lastArgs = void 0;
    if (args)
      fn(...args);
  };
  const wrapped = (...args) => {
    lastArgs = args;
    if (timer !== void 0)
      clearTimeout(timer);
    timer = setTimeout(invoke, wait3);
  };
  wrapped.flush = () => {
    if (timer === void 0)
      return;
    clearTimeout(timer);
    invoke();
  };
  wrapped.cancel = () => {
    if (timer === void 0)
      return;
    clearTimeout(timer);
    timer = void 0;
    lastArgs = void 0;
  };
  return wrapped;
}
var MAX_BYTES = 2097152;
var MAX_TEX = 65536;
function mathClone(value, maxBytes = MAX_BYTES) {
  let nodes = 0;
  const path = /* @__PURE__ */ new Set();
  const visit = (v, depth) => {
    if (++nodes > 2e4 || depth > 96)
      throw new Error("math data exceeds the node or depth limit");
    if (v === null || typeof v === "string" || typeof v === "boolean")
      return;
    if (typeof v === "number") {
      if (!Number.isFinite(v))
        throw new Error("math data holds a non-finite number");
      return;
    }
    if (typeof v !== "object" || path.has(v))
      throw new Error("math data must be acyclic JSON");
    const proto = Object.getPrototypeOf(v);
    if (!Array.isArray(v) && proto !== Object.prototype && proto !== null)
      throw new Error("math data must hold plain objects");
    path.add(v);
    for (const [k, x] of Object.entries(v)) {
      if (k === "__proto__" || k === "prototype" || k === "constructor")
        throw new Error(`math data key "${k}"`);
      visit(x, depth + 1);
    }
    path.delete(v);
  };
  visit(value, 0);
  if (new TextEncoder().encode(JSON.stringify(value)).length > maxBytes)
    throw new Error("math data exceeds the size limit");
  return structuredClone(value);
}
function mathText(value) {
  if (typeof value !== "string" || new TextEncoder().encode(value).length > MAX_TEX)
    throw new Error("TeX must be a string of at most 65,536 bytes");
  return value;
}
var MORPH_METHODS = [
  "morph",
  "getRenderer",
  "htmlStringToVNodes",
  "renderMarkup",
  "domNodeToVNode",
  "registerDelegatedEvent",
  "clearDelegatedEventsDeep",
  "handleLifecycleEventsForOnMount"
];
var RUNTIME_INCOMPLETE = "defuss-shadcn: runtime incomplete; load core before component scripts, or load all alone";
function defussQuery() {
  const candidate = Reflect.get(globalThis, "df$");
  if (typeof candidate === "function") {
    const prototype = Reflect.get(candidate, "fn");
    if (typeof Reflect.get(candidate, "queryVersion") === "string" && typeof prototype === "object" && prototype !== null && typeof Reflect.get(prototype, "morph") === "function" && MORPH_METHODS.every((name) => typeof Reflect.get(candidate, name) === "function")) {
      return candidate;
    }
  }
  throw new Error(RUNTIME_INCOMPLETE);
}
var TEXT_KINDS = ["subtitles", "captions", "descriptions"];
var num = (v, fallback) => {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : fallback;
};
var pad = (n) => String(n).padStart(2, "0");
var esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
var put = (el2, name, value) => {
  if (el2.getAttribute(name) !== value)
    defussQuery()(el2).attr(name, value);
};
function mediaTime(seconds2, total = seconds2) {
  const s = Number.isFinite(seconds2) && seconds2 > 0 ? Math.floor(seconds2 + 1e-6) : 0;
  const h2 = Math.floor(s / 3600);
  const m = Math.floor(s % 3600 / 60);
  return h2 > 0 || Number.isFinite(total) && total >= 3600 ? `${h2}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
function mediaOf(root) {
  if (!root)
    return null;
  if (root instanceof HTMLMediaElement)
    return root;
  return defussQuery()(root).find("video, audio").get(0) ?? null;
}
function controlsOf(root, prefix, inside = true) {
  const $ = defussQuery();
  const sel = `[data-${prefix}-action], [data-${prefix}-output]`;
  const out = inside ? $(root).find(sel).toArray() : [];
  if (root.id)
    for (const bound of $(`[data-${prefix}-for="${CSS.escape(root.id)}"]`).toArray()) {
      if (bound.matches(sel))
        out.push(bound);
      out.push(...$(bound).find(sel).toArray());
    }
  return out;
}
function playerOf(control, prefix) {
  const near = control.closest(`[data-${prefix}-for], .${prefix}`);
  if (!near)
    return null;
  const id = near.getAttribute(`data-${prefix}-for`);
  if (id === null)
    return near;
  return defussQuery()(`#${CSS.escape(id)}`).get(0) ?? null;
}
function mediaRead(root) {
  const m = mediaOf(root);
  return {
    playing: !!m && !m.paused && !m.ended,
    config: {
      time: m ? m.currentTime : 0,
      duration: m && Number.isFinite(m.duration) ? m.duration : 0,
      rate: m ? m.playbackRate : 1,
      volume: m ? m.volume : 1,
      muted: m ? m.muted : false,
      captions: m ? shownKey(root, m) : ""
    }
  };
}
function shownKey(root, m) {
  if (root._mediaCaptions === false || !root._mediaTrack)
    return "";
  return mediaTextList(m).find((e) => e.track === root._mediaTrack)?.key ?? "";
}
function mediaTextTracks(media, tracks, owner, replace = true) {
  if (typeof VTTCue === "undefined")
    return [];
  const reg = media._mediaTexts ??= /* @__PURE__ */ new Map();
  const retired = media._mediaRetired ??= /* @__PURE__ */ new WeakSet();
  const wanted = (Array.isArray(tracks) ? tracks : []).filter((t) => t && t.id != null && Array.isArray(t.items));
  const ids = new Set(wanted.map((t) => String(t.id)));
  const empty = (k) => {
    for (const cue of k.cues)
      k.track.removeCue(cue);
    k.cues = [];
    if (k.track.mode !== "disabled")
      k.track.mode = "disabled";
  };
  if (replace) {
    for (const [key, k] of reg)
      if (k.owner === owner && !k.retired && !ids.has(key)) {
        empty(k);
        k.retired = true;
      }
  }
  const before2 = mediaTextList(media).some((e) => e.track.mode !== "disabled");
  const fresh = [];
  for (const t of wanted) {
    const key = String(t.id);
    const kind = TEXT_KINDS.includes(String(t.kind)) ? String(t.kind) : "subtitles";
    let k = reg.get(key);
    if (k && k.kind !== kind) {
      empty(k);
      retired.add(k.track);
      reg.delete(key);
      k = void 0;
    }
    if (k?.retired) {
      k.retired = false;
      fresh.push({ k, first: !!t.default });
    }
    if (k)
      k.owner = owner;
    else {
      k = {
        track: media.addTextTrack(kind, String(t.label ?? key), String(t.lang ?? "")),
        owner,
        kind,
        label: "",
        lang: "",
        cues: []
      };
      k.track.mode = "disabled";
      reg.set(key, k);
      fresh.push({ k, first: !!t.default });
    }
    k.label = String(t.label ?? key);
    k.lang = String(t.lang ?? "");
    for (const cue of k.cues)
      k.track.removeCue(cue);
    k.cues = [];
    for (const item of t.items) {
      const start = num(item?.start, NaN);
      const end = num(item?.end, NaN);
      const text2 = String(item?.text ?? item?.label ?? "");
      if (Number.isFinite(start) && Number.isFinite(end) && end > start && text2) {
        const cue = new VTTCue(start, end, text2);
        k.track.addCue(cue);
        k.cues.push(cue);
      }
    }
  }
  if (!before2 && fresh.length)
    (fresh.find((f) => f.first) ?? fresh[0]).k.track.mode = "showing";
  return [...ids];
}
function mediaTextList(media) {
  const reg = media._mediaTexts ?? /* @__PURE__ */ new Map();
  const retired = media._mediaRetired;
  const keyOf2 = /* @__PURE__ */ new Map();
  for (const [key, k] of reg)
    keyOf2.set(k.track, key);
  const seen = new Set(reg.keys());
  const out = [];
  Array.from(media.textTracks).forEach((t, i) => {
    if (!TEXT_KINDS.includes(t.kind) || retired?.has(t))
      return;
    const keyed = keyOf2.get(t);
    if (keyed !== void 0) {
      const k = reg.get(keyed);
      if (!k.retired)
        out.push({ key: keyed, kind: t.kind, label: k.label, lang: k.lang, track: t });
      return;
    }
    const base2 = t.id || t.language || t.label || `track-${i + 1}`;
    let key = base2;
    for (let n = 2; seen.has(key); n++)
      key = `${base2}-${n}`;
    seen.add(key);
    out.push({ key, kind: t.kind, label: t.label || key, lang: t.language, track: t });
  });
  return out;
}
function mediaMarkup(root, prefix, name, config, controls = defussQuery()(root).find(`[data-${prefix}-action]`).toArray()) {
  const $ = defussQuery();
  const pressed = (el2, on) => put(el2, "aria-pressed", on ? "true" : "false");
  for (const el2 of controls) {
    const action = el2.getAttribute(`data-${prefix}-action`);
    if (action === "toggle")
      pressed(el2, name === "playing");
    else if (action === "mute" && config.muted !== void 0)
      pressed(el2, !!config.muted);
    else if (action === "captions" && config.captions !== void 0)
      pressed(el2, config.captions !== "" && config.captions !== false);
    else if (action === "volume" && config.volume !== void 0 && el2 instanceof HTMLInputElement) {
      put(el2, "value", String(config.volume));
      if (el2.value !== String(config.volume))
        el2.value = String(config.volume);
    } else if (action === "rate" && config.rate !== void 0) {
      if (el2 instanceof HTMLSelectElement)
        for (const option of Array.from(el2.options)) {
          const on = num(option.value, NaN) === config.rate;
          put(option, "selected", on ? "" : null);
          if (on && el2.value !== option.value)
            el2.value = option.value;
        }
      else if (el2.hasAttribute("data-value"))
        pressed(el2, num(el2.getAttribute("data-value"), NaN) === config.rate);
    }
  }
  const media = root instanceof HTMLMediaElement ? root : $(root).find("video, audio").get(0);
  if (media && config.muted !== void 0)
    put(media, "muted", config.muted ? "" : null);
}
function paintCaptions(root, prefix) {
  const overlay = defussQuery()(root).find(`.${prefix}-captions`);
  if (!overlay.length)
    return;
  const track = root._mediaTrack;
  const t = mediaOf(root)?.currentTime ?? 0;
  const text2 = root._mediaCaptions !== false && track?.cues ? Array.from(track.cues).filter((c) => c.startTime <= t && t < c.endTime).map((c) => (c.text ?? "").replace(/<[^>]+>/g, "")).join(`
`) : "";
  if (overlay.text() !== text2)
    overlay.text(text2);
}
function takeCaptions(root, prefix) {
  const m = mediaOf(root);
  if (!m)
    return;
  const list = mediaTextList(m);
  const asked = root._mediaWanted ? list.find((e) => e.key === root._mediaWanted) : void 0;
  if (asked)
    root._mediaWanted = void 0;
  const showing = list.filter((e) => e.track.mode === "showing").pop();
  const chosen = asked ?? showing ?? list.find((e) => e.track === root._mediaTrack) ?? list[0];
  root._mediaTrack = chosen?.track;
  for (const e of list) {
    const mode = e === chosen && root._mediaCaptions !== false ? "hidden" : "disabled";
    if (e.track.mode !== mode)
      e.track.mode = mode;
  }
  const track = root._mediaTrack;
  if (track && !(root._mediaCued ??= /* @__PURE__ */ new WeakSet()).has(track)) {
    root._mediaCued.add(track);
    track.addEventListener("cuechange", () => paintCaptions(root, prefix));
  }
  paintCaptions(root, prefix);
  captionsMenus(root, prefix, list);
}
var menuLabels = (root) => ({
  off: "Off",
  subtitles: "Subtitles",
  descriptions: "Video captions",
  ...root._mediaLabels
});
var menuItem = (key, text2, extra = "") => `<button class="dropdown-item dropdown-radio" role="menuitemradio" aria-checked="false" tabindex="-1" data-value="${esc(key)}">${esc(text2)}${extra}</button>`;
function captionsMenus(root, prefix, list) {
  const $ = defussQuery();
  const shown = root._mediaCaptions === false ? "" : list.find((e) => e.track === root._mediaTrack)?.key ?? "";
  const labels = menuLabels(root);
  const heard = list.filter((e) => e.kind !== "descriptions");
  const seen = list.filter((e) => e.kind === "descriptions");
  let items = menuItem("", labels.off);
  for (const [name, entries2] of [
    [labels.subtitles, heard],
    [labels.descriptions, seen]
  ]) {
    if (!entries2.length)
      continue;
    items += '<div class="dropdown-separator" role="separator"></div>';
    items += entries2.length === 1 ? menuItem(entries2[0].key, name, `<span class="dropdown-shortcut">${esc(entries2[0].label)}</span>`) : `<div class="dropdown-sub"><button class="dropdown-item dropdown-sub-trigger" role="menuitem" tabindex="-1">${esc(name)}<span class="dropdown-shortcut" data-${prefix}-menu-current></span></button><div class="dropdown-content dropdown-sub-content" role="menu" popover aria-label="${esc(name)}" data-size="sm">${entries2.map((e) => menuItem(e.key, e.label)).join("")}</div></div>`;
  }
  for (const control of controlsOf(root, prefix)) {
    if (control.getAttribute(`data-${prefix}-action`) !== "captions")
      continue;
    let menu = control._mediaMenu;
    if (list.length < 2) {
      if (menu)
        for (const name of ["popovertarget", "aria-haspopup", "aria-controls", "aria-expanded"])
          put(control, name, null);
      continue;
    }
    if (!menu) {
      let id = `${control.id || root.id || prefix}-captions-menu`;
      for (let n = 2; $(`#${CSS.escape(id)}`).length; n++)
        id = `${control.id || root.id || prefix}-captions-menu-${n}`;
      menu = $(`<div class="dropdown-content" role="menu" popover id="${esc(id)}" data-size="sm" data-align="end" aria-label="${esc(control.getAttribute("aria-label") ?? "Captions")}"></div>`).get(0);
      control._mediaMenu = menu;
      const choose = (item) => {
        if (!item || !item.hasAttribute("data-value") || !root.api)
          return;
        const m = mediaOf(root);
        root.api.setState(m && !m.paused && !m.ended ? "playing" : "default", {
          captions: item.getAttribute("data-value") ?? ""
        });
        if (menu.matches(":popover-open"))
          menu.hidePopover();
      };
      menu.addEventListener("click", (e) => choose(e.target.closest('[role="menuitemradio"]')));
      menu.addEventListener("dropdown:select", (e) => choose(e.detail?.item));
      put(control, "data-dropdown-trigger", id);
      if (root.contains(control))
        $(root).append(menu);
      else
        $(control).after(menu);
    }
    put(control, "popovertarget", menu.id);
    if (control.hasAttribute("data-init")) {
      put(control, "aria-haspopup", "menu");
      put(control, "aria-controls", menu.id);
    }
    if (menu._mediaItems !== items) {
      menu._mediaItems = items;
      $(menu).html(items);
    }
    for (const item of $(menu).find('[role="menuitemradio"]').toArray())
      put(item, "aria-checked", item.getAttribute("data-value") === shown ? "true" : "false");
    for (const current2 of $(menu).find(`[data-${prefix}-menu-current]`).toArray()) {
      const sub = current2.closest(".dropdown-sub");
      const on = sub ? $(sub).find('[role="menuitemradio"][aria-checked="true"]').get(0) : void 0;
      const text2 = on ? $(on).text() : "";
      if ($(current2).text() !== text2)
        $(current2).text(text2);
    }
  }
}
function mediaPaint(root, prefix) {
  const $ = defussQuery();
  const { playing: playing2, config } = mediaRead(root);
  const controls = controlsOf(root, prefix);
  mediaMarkup(root, prefix, playing2 ? "playing" : "default", config, controls);
  const total = mediaTime(config.duration);
  for (const el2 of controls) {
    const action = el2.getAttribute(`data-${prefix}-action`);
    const output = el2.getAttribute(`data-${prefix}-output`);
    if (action === "seek" && el2 instanceof HTMLInputElement) {
      if (config.duration > 0)
        put(el2, "max", String(config.duration));
      put(el2, "aria-valuetext", `${mediaTime(config.time, config.duration)} of ${total}`);
      if (!el2._mediaDragging && Math.abs(num(el2.value, 0) - config.time) > 0.05) {
        const slider = el2.api;
        if (slider?.setState)
          slider.setState("default", { value: config.time });
        else
          el2.value = String(config.time);
      }
    } else if (action === "fullscreen") {
      put(el2, "aria-pressed", document.fullscreenElement === root ? "true" : "false");
    }
    if (output) {
      const text2 = output === "duration" ? total : output === "remaining" ? `-${mediaTime(config.duration - config.time, config.duration)}` : mediaTime(config.time, config.duration);
      if ($(el2).text() !== text2)
        $(el2).text(text2);
    }
  }
  paintCaptions(root, prefix);
}
function mediaApply(root, prefix, name, config, incoming) {
  const m = mediaOf(root);
  if ("captions" in incoming) {
    const v = incoming.captions;
    root._mediaCaptions = !(v === false || v === "" || v === null);
    root._mediaWanted = typeof v === "string" && v !== "" ? v : void 0;
    takeCaptions(root, prefix);
  }
  if (m) {
    const rate = num(incoming.rate, 0);
    if (rate > 0 && m.playbackRate !== rate)
      m.playbackRate = rate;
    if ("volume" in incoming) {
      const v = Math.min(1, Math.max(0, num(incoming.volume, m.volume)));
      if (m.volume !== v)
        m.volume = v;
    }
    if ("muted" in incoming && m.muted !== !!incoming.muted)
      m.muted = !!incoming.muted;
    if ("time" in incoming) {
      const end = Number.isFinite(m.duration) ? m.duration : Infinity;
      const t = Math.min(end, Math.max(0, num(incoming.time, m.currentTime)));
      if (Math.abs(m.currentTime - t) > 1e-3)
        m.currentTime = t;
    }
  }
  mediaMarkup(root, prefix, name, config, controlsOf(root, prefix));
  if (!m)
    return;
  if (name === "playing" && m.paused)
    return m.play().then(() => {
      return;
    }, () => {
      return;
    });
  if (name !== "playing" && !m.paused)
    m.pause();
  return;
}
function mediaTracks(root, prefix, tracks, replace = false) {
  const m = mediaOf(root);
  if (!m)
    return [];
  const keys2 = mediaTextTracks(m, tracks, root, replace);
  takeCaptions(root, prefix);
  return keys2;
}
function drive(root, prefix, control, event) {
  const api = root.api;
  const m = mediaOf(root);
  if (!api || !m)
    return;
  const now = m.paused || m.ended ? "default" : "playing";
  const action = control.getAttribute(`data-${prefix}-action`);
  const value = control.value;
  if (event.type === "click") {
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement)
      return;
    if (action === "toggle")
      api.setState(now === "playing" ? "default" : "playing");
    else if (action === "play")
      api.setState("playing");
    else if (action === "pause")
      api.setState("default");
    else if (action === "skip")
      api.setState(now, { time: m.currentTime + num(control.getAttribute("data-value"), 0) });
    else if (action === "mute")
      api.setState(now, { muted: !m.muted });
    else if (action === "captions") {
      takeCaptions(root, prefix);
      if (!control.hasAttribute("popovertarget"))
        api.setState(now, { captions: root._mediaCaptions === false || !root._mediaTrack ? true : "" });
    } else if (action === "rate" && control.hasAttribute("data-value"))
      api.setState(now, { rate: num(control.getAttribute("data-value"), 1) });
    else if (action === "fullscreen") {
      if (document.fullscreenElement === root)
        document.exitFullscreen?.().catch(() => {
          return;
        });
      else
        root.requestFullscreen?.().catch(() => {
          return;
        });
    }
    return;
  }
  if (action === "seek" && control instanceof HTMLInputElement)
    api.setState(now, { time: num(value, 0) });
  else if (action === "volume" && control instanceof HTMLInputElement) {
    const v = num(value, 1);
    api.setState(now, v > 0 && m.muted ? { volume: v, muted: false } : { volume: v });
  } else if (action === "rate" && control instanceof HTMLSelectElement)
    api.setState(now, { rate: num(value, 1) });
}
function delegate(prefix) {
  const flag = `__${prefix}MediaInit`;
  if (document[flag])
    return;
  document[flag] = true;
  const handle = (event) => {
    const control = event.target?.closest?.(`[data-${prefix}-action]`);
    const root = control && playerOf(control, prefix);
    if (control && root)
      drive(root, prefix, control, event);
  };
  document.addEventListener("click", handle);
  document.addEventListener("input", handle);
  document.addEventListener("change", (event) => {
    if (event.target instanceof HTMLInputElement)
      event.target._mediaDragging = false;
  });
  document.addEventListener("pointerdown", (event) => {
    const t = event.target?.closest?.(`input[data-${prefix}-action="seek"]`);
    if (t)
      t._mediaDragging = true;
  });
  document.addEventListener("pointerup", () => {
    for (const t of defussQuery()(`input[data-${prefix}-action="seek"]`).toArray())
      t._mediaDragging = false;
  });
}
function bindMedia(root, prefix, report) {
  const $ = defussQuery();
  const m = mediaOf(root);
  const own2 = $(root).find(`[data-${prefix}-action]`).toArray();
  const captions = own2.find((el2) => el2.getAttribute(`data-${prefix}-action`) === "captions");
  root._mediaCaptions = captions ? captions.getAttribute("aria-pressed") !== "false" : true;
  const source = $(root).find(`script.${prefix}-tracks`).get(0);
  if (m && source) {
    let data = null;
    try {
      data = JSON.parse($(source).text() || "null");
    } catch {
      data = null;
    }
    if (data && typeof data === "object") {
      if (data.labels && typeof data.labels === "object")
        root._mediaLabels = { ...data.labels };
      mediaTextTracks(m, data.tracks ?? [], root);
    }
  }
  for (const el2 of controlsOf(root, prefix))
    if (el2.getAttribute(`data-${prefix}-action`) === "fullscreen" && !document.fullscreenEnabled)
      put(el2, "hidden", "");
  if (m) {
    const volume2 = own2.find((el2) => el2.getAttribute(`data-${prefix}-action`) === "volume");
    if (volume2)
      m.volume = Math.min(1, Math.max(0, num(volume2.getAttribute("value"), 1)));
    const rate = own2.find((el2) => el2 instanceof HTMLSelectElement && el2.getAttribute(`data-${prefix}-action`) === "rate");
    if (rate && num(rate.value, 0) > 0)
      m.playbackRate = num(rate.value, 1);
    const changed = () => {
      mediaPaint(root, prefix);
      report();
    };
    for (const type of [
      "play",
      "pause",
      "ended",
      "timeupdate",
      "seeking",
      "seeked",
      "volumechange",
      "ratechange",
      "loadedmetadata",
      "durationchange",
      "emptied"
    ])
      m.addEventListener(type, changed);
    m.textTracks.addEventListener("addtrack", () => takeCaptions(root, prefix));
    $(m).find("track").on("load", () => paintCaptions(root, prefix));
    m.textTracks.addEventListener("change", () => takeCaptions(root, prefix));
    takeCaptions(root, prefix);
    if (m instanceof HTMLVideoElement)
      m.addEventListener("click", () => {
        if (m.controls || !root.api)
          return;
        root.api.setState(m.paused || m.ended ? "playing" : "default");
      });
  }
  root.addEventListener("fullscreenchange", () => mediaPaint(root, prefix));
  delegate(prefix);
  mediaPaint(root, prefix);
}
var isObject = (v) => v !== null && typeof v === "object";
function valueType(value, rules) {
  if (rules?.type)
    return rules.type;
  if (rules?.options)
    return "enum";
  if (value === null)
    return "null";
  if (Array.isArray(value))
    return "array";
  if (typeof value === "object")
    return "object";
  if (typeof value === "boolean")
    return "boolean";
  if (typeof value === "number")
    return "number";
  if (typeof value === "string") {
    if (/^#[0-9a-f]{6}$/i.test(value))
      return "color";
    if (/^\d{4}-\d{2}-\d{2}$/.test(value))
      return "date";
    if (value.includes(`
`))
      return "text";
  }
  return "string";
}
function builtinEditor(type, value, rules, options = {}) {
  const dfDollar3 = defussQuery();
  const size2 = options.size ?? "xs";
  if (type === "boolean") {
    const el3 = document.createElement("input");
    el3.type = "checkbox";
    el3.className = "switch";
    el3.setAttribute("role", "switch");
    el3.checked = !!value;
    return { el: el3, getValue: () => el3.checked, immediate: true };
  }
  if (type === "enum") {
    const el3 = document.createElement("select");
    el3.className = "select";
    el3.dataset.size = size2;
    const choices = rules?.options ?? [];
    for (const opt of choices) {
      const o = document.createElement("option");
      const [v, label] = isObject(opt) ? [opt.value, opt.label ?? opt.value] : [opt, opt];
      o.value = String(v);
      dfDollar3(o).text(String(label));
      if (v === value)
        o.selected = true;
      el3.append(o);
    }
    const values = choices.map((o) => isObject(o) ? o.value : o);
    return { el: el3, getValue: () => values.find((v) => String(v) === el3.value) ?? el3.value, immediate: true };
  }
  if (type === "text" || type === "object" || type === "array" || type === "json") {
    const el3 = document.createElement("textarea");
    el3.className = "textarea";
    el3.rows = type === "text" ? 3 : 5;
    const json = type !== "text";
    el3.value = json ? JSON.stringify(value, null, 2) : String(value ?? "");
    return {
      el: el3,
      multiline: true,
      getValue: () => json ? JSON.parse(el3.value) : el3.value,
      validate: () => {
        if (!json)
          return "";
        try {
          JSON.parse(el3.value);
          return "";
        } catch (error) {
          return String(error.message ?? error);
        }
      }
    };
  }
  const el2 = document.createElement("input");
  el2.className = type === "color" ? options.colorClass ?? "" : "input";
  if (type !== "color")
    el2.dataset.size = size2;
  el2.type = type === "number" ? "number" : type === "color" ? "color" : type === "date" ? "date" : "text";
  if (type === "number") {
    el2.step = String(rules?.step ?? "any");
    if (rules?.min != null)
      el2.min = String(rules.min);
    if (rules?.max != null)
      el2.max = String(rules.max);
    el2.inputMode = "decimal";
  }
  el2.value = value == null ? "" : String(value);
  return {
    el: el2,
    immediate: type === "color" || type === "date",
    getValue: () => type === "number" ? el2.value === "" ? null : el2.valueAsNumber : type === "null" && el2.value === "" ? null : el2.value,
    validate: () => type === "number" && el2.value !== "" && Number.isNaN(el2.valueAsNumber) ? "not a number" : el2.validity && !el2.validity.valid ? el2.validationMessage : ""
  };
}
function asEditor(custom) {
  if (!custom)
    return null;
  if (custom instanceof HTMLElement) {
    const el2 = custom;
    return {
      el: el2,
      immediate: el2.type === "checkbox" || el2.tagName === "SELECT",
      getValue: () => el2.type === "checkbox" ? el2.checked : el2.type === "number" || el2.type === "range" ? el2.valueAsNumber : el2.value
    };
  }
  if (isObject(custom) && custom.el instanceof HTMLElement && typeof custom.getValue === "function")
    return custom;
  return null;
}
function editorControl(editor) {
  const sel = "input, select, textarea, button, [tabindex]";
  return editor.el.matches?.(sel) ? editor.el : defussQuery()(editor.el).find(sel).get(0) ?? editor.el;
}
function focusEditor(editor) {
  const target = editorControl(editor);
  (editor.focus ?? (() => target.focus?.()))();
  if (target.select && !["checkbox", "color", "date", "range"].includes(target.type))
    target.select();
}
function editorProblem(rules, value) {
  if (!rules)
    return "";
  const say2 = (fallback) => rules.message || fallback;
  const empty = value === null || value === void 0 || value === "" || Array.isArray(value) && !value.length;
  if (rules.required && empty)
    return say2("Required");
  if (empty)
    return "";
  if (typeof value === "number") {
    if (Number.isNaN(value))
      return say2("Not a number");
    if (rules.integer && !Number.isInteger(value))
      return say2("Must be a whole number");
    if (rules.min != null && value < rules.min)
      return say2(`Must be at least ${rules.min}`);
    if (rules.max != null && value > rules.max)
      return say2(`Must be at most ${rules.max}`);
  }
  if (typeof value === "string") {
    if (rules.minLength != null && value.length < rules.minLength)
      return say2(`At least ${rules.minLength} characters`);
    if (rules.maxLength != null && value.length > rules.maxLength)
      return say2(`At most ${rules.maxLength} characters`);
    if (rules.pattern && !new RegExp(`^(?:${rules.pattern})$`).test(value))
      return say2("Does not match the expected format");
  }
  if (Array.isArray(value)) {
    if (rules.minItems != null && value.length < rules.minItems)
      return say2(`At least ${rules.minItems}`);
    if (rules.maxItems != null && value.length > rules.maxItems)
      return say2(`At most ${rules.maxItems}`);
  }
  return "";
}
function editorKey(e, editor) {
  if (e.key === "Escape")
    return "cancel";
  if (e.key === "Enter" && (!(editor.multiline || editor.ownsEnter) || e.metaKey || e.ctrlKey))
    return "commit";
  if (e.key === "Tab")
    return e.shiftKey ? "prev" : "next";
  return null;
}
var RECORDS_MIME = "application/x-defuss-records+json";
var current = null;
function dropEffects(value) {
  const words = (value ?? "").split(/\s+/).filter((w) => w === "move" || w === "copy");
  return words.length ? [...new Set(words)] : ["move", "copy"];
}
function subtreeOf(rows, roots, fields) {
  const take = new Set(roots);
  if (fields.parentIdField) {
    const children = /* @__PURE__ */ new Map();
    for (const r of rows) {
      const p = r[fields.parentIdField] ?? null;
      if (!children.has(p))
        children.set(p, []);
      children.get(p).push(r);
    }
    const queue = [...roots];
    while (queue.length) {
      const id = queue.shift();
      for (const child of children.get(id) ?? []) {
        const cid = child[fields.idField];
        if (take.has(cid))
          continue;
        take.add(cid);
        queue.push(cid);
      }
    }
  }
  return rows.filter((r) => take.has(r[fields.idField]));
}
function topRoots(records, roots, fields) {
  if (!fields.parentIdField)
    return [...roots];
  const byId = new Map(records.map((r) => [r[fields.idField], r]));
  const set2 = new Set(roots);
  return roots.filter((id) => {
    let parent = byId.get(id)?.[fields.parentIdField];
    const seen = /* @__PURE__ */ new Set();
    while (parent != null && !seen.has(parent)) {
      if (set2.has(parent))
        return false;
      seen.add(parent);
      parent = byId.get(parent)?.[fields.parentIdField];
    }
    return true;
  });
}
function startRecordDrag(e, drag, text2, label) {
  current = drag;
  const dt = e.dataTransfer;
  if (!dt)
    return;
  const payload = {
    version: 1,
    records: drag.records,
    roots: drag.roots,
    idField: drag.idField,
    parentIdField: drag.parentIdField
  };
  try {
    dt.setData(RECORDS_MIME, JSON.stringify(payload));
  } catch {
  }
  dt.setData("text/plain", text2.plain);
  dt.setData("text/html", text2.html);
  dt.effectAllowed = drag.effects.length === 2 ? "copyMove" : drag.effects[0];
  const image = document.createElement("div");
  image.className = "record-drag-image";
  image.textContent = label;
  image.style.cssText = "position:absolute;top:-1000px;left:0;padding:0.25rem 0.625rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--popover);color:var(--popover-foreground);font:500 0.8125rem/1.4 var(--font-sans);white-space:nowrap;box-shadow:var(--shadow-md)";
  document.body.append(image);
  dt.setDragImage(image, -12, -12);
  setTimeout(() => image.remove());
}
var recordDrag = () => current?.source.isConnected ? current : null;
var carriesRecords = (e) => !!recordDrag() || !!e.dataTransfer?.types.includes(RECORDS_MIME);
function endRecordDrag(drag) {
  if (!drag || drag === current)
    current = null;
}
function dropEffectFor(e, target, drag) {
  const allowed = (drag ? drag.effects : ["copy"]).filter((x) => target.includes(x));
  if (!allowed.length)
    return null;
  if (allowed.length === 1)
    return allowed[0];
  return e.altKey || e.ctrlKey ? "copy" : "move";
}
function droppedRecords(e) {
  const drag = recordDrag();
  if (drag)
    return {
      version: 1,
      records: drag.records,
      roots: drag.roots,
      idField: drag.idField,
      parentIdField: drag.parentIdField
    };
  try {
    const data = JSON.parse(e.dataTransfer?.getData(RECORDS_MIME) || "null");
    if (data?.version === 1 && Array.isArray(data.records) && Array.isArray(data.roots) && data.idField)
      return data;
  } catch {
  }
  return null;
}
function placeRecords(spec) {
  const { idField, parentIdField, from, at } = spec;
  const fromParent = from.parentIdField;
  const roots = topRoots(from.records, from.roots, from);
  const moving = new Set(from.records.map((r) => r[from.idField]));
  if (spec.within && at.id !== null && moving.has(at.id))
    return null;
  const base2 = spec.within ? spec.rows.filter((r) => !moving.has(r[idField])) : spec.rows.slice();
  const target = at.id === null ? null : base2.find((r) => r[idField] === at.id);
  if (at.id !== null && !target)
    return null;
  const taken = new Set(base2.map((r) => r[idField]));
  let next = Math.max(0, ...[...taken].filter((x) => typeof x === "number" && Number.isFinite(x))) + 1;
  const ids = /* @__PURE__ */ new Map();
  for (const r of from.records) {
    const old = r[from.idField];
    let id = old;
    if (spec.copy || taken.has(id)) {
      if (typeof old === "number")
        id = next++;
      else
        for (let n = 2; taken.has(id = `${old}-${n}`); n++)
          ;
    }
    taken.add(id);
    ids.set(old, id);
  }
  const parent = !parentIdField ? null : at.place === "into" ? at.id : at.place === "end" ? null : target?.[parentIdField] ?? null;
  const rootSet = new Set(roots);
  const inserted = from.records.map((r) => {
    const old = r[from.idField];
    const record = { ...r };
    delete record[from.idField];
    record[idField] = ids.get(old);
    if (parentIdField) {
      const was = fromParent ? r[fromParent] : null;
      if (fromParent && fromParent !== parentIdField)
        delete record[fromParent];
      record[parentIdField] = rootSet.has(old) || !ids.has(was) ? parent : ids.get(was);
    }
    return record;
  });
  const index = at.place === "end" || at.place === "into" || !target ? base2.length : base2.indexOf(target) + (at.place === "after" ? 1 : 0);
  return {
    rows: [...base2.slice(0, index), ...inserted, ...base2.slice(index)],
    inserted,
    roots: roots.map((id) => ids.get(id))
  };
}
function withoutRecords(rows, records, idField) {
  const gone = new Set(records.map((r) => r[idField]));
  return rows.filter((r) => !gone.has(r[idField]));
}
var DEFAULT_LOCALE = "en";
function valid(tag) {
  const t = tag?.trim();
  if (!t)
    return null;
  try {
    return Intl.getCanonicalLocales(t)[0] ?? null;
  } catch {
    return null;
  }
}
function textLocale(el2) {
  return valid(el2?.closest?.("[lang]")?.getAttribute("lang")) ?? valid(typeof document !== "undefined" ? document.documentElement?.getAttribute("lang") : null) ?? DEFAULT_LOCALE;
}
var handlers = /* @__PURE__ */ new Map();
var listening = false;
var isEditable = (target) => target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]') !== null);
var isEditableTarget = (event) => isEditable(event.target);
function onKeydown(event) {
  const editable = isEditable(event.target);
  for (const [handler, opts] of handlers) {
    if (editable && !opts.editable)
      continue;
    if (handler(event) === true)
      break;
  }
}
function bindGlobalKeys(handler, options = {}) {
  handlers.set(handler, { ...options });
  if (!listening && typeof document !== "undefined") {
    listening = true;
    document.addEventListener("keydown", onKeydown);
  }
  return () => {
    handlers.delete(handler);
    if (handlers.size === 0 && listening) {
      listening = false;
      document.removeEventListener("keydown", onKeydown);
    }
  };
}
var ENTRANCES = [
  "up",
  "down",
  "left",
  "right",
  "zoom",
  "zoom-out",
  "pop",
  "spin",
  "flip",
  "skew",
  "blur",
  "wipe",
  "wipe-up",
  "iris",
  "fade"
];
var active = /* @__PURE__ */ new WeakMap();
var owned = (el2, prefix) => el2.getAnimations({ subtree: false }).filter((a) => typeof a.animationName === "string" && a.animationName.startsWith(prefix));
function trigger(el2, attr, effect, prefix, options = {}) {
  const style = el2.style;
  if (effect !== void 0)
    el2.setAttribute(attr, effect);
  const animations = owned(el2, prefix);
  for (const animation of animations)
    animation.cancel();
  style.setProperty("--df-motion-base-opacity", getComputedStyle(el2).opacity);
  if (options.duration !== void 0)
    style.setProperty("--df-motion-duration", `${options.duration}ms`);
  if (options.delay !== void 0)
    style.setProperty("--df-motion-delay", `${options.delay}ms`);
  if (options.easing !== void 0)
    style.setProperty("--df-motion-ease", options.easing);
  if (options.distance !== void 0)
    style.setProperty("--df-motion-distance", options.distance);
  for (const animation of animations)
    animation.play();
  active.set(el2, animations);
  const finished = Promise.all(animations.map((a) => a.finished.catch(() => {
    return;
  }))).then(() => {
    if (active.get(el2) !== animations)
      return;
    active.delete(el2);
  });
  return {
    finished,
    cancel() {
      if (active.get(el2) !== animations)
        return;
      animations.forEach((a) => a.cancel());
      active.delete(el2);
      el2.removeAttribute(attr);
    }
  };
}
function entrance(element, effect, options = {}) {
  const current2 = element.getAttribute("data-df-entrance") ?? void 0;
  const target = effect ?? current2;
  if (target !== void 0 && !ENTRANCES.includes(target)) {
    throw new Error(`motion: unknown entrance "${target}" (supported: ${ENTRANCES.join(", ")})`);
  }
  return trigger(element, "data-df-entrance", target, "df-enter-", options);
}
function draw(element, options = {}) {
  return trigger(element, "data-df-draw", void 0, "df-draw", options);
}
function revealAttr(direction, delay2) {
  const dir = ENTRANCES.includes(String(direction)) ? String(direction) : "up";
  const ms = delay2 === void 0 ? -1 : Math.max(0, Number(delay2) || 0);
  const attrs = { "data-df-entrance": dir };
  if (ms > 0)
    attrs.style = `--df-motion-delay:${ms}ms`;
  return attrs;
}
function coerceIndex(raw, fallback) {
  const n = typeof raw === "number" ? raw : parseInt(String(raw), 10);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}
function clampIndex(raw, count) {
  if (count <= 0)
    return 0;
  return Math.min(count - 1, Math.max(0, coerceIndex(raw, 0)));
}
var COUNT_KEY = "_presentationCount";
function animateCount(el2, opts = {}) {
  const num4 = (raw, fallback) => {
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) ? n : fallback;
  };
  const to = opts.to ?? num4(el2.dataset.count, 0);
  const from = opts.from ?? num4(el2.dataset.countFrom, 0);
  const duration = Math.max(0, opts.duration ?? num4(el2.dataset.countDuration, 1200));
  const delay2 = Math.max(0, opts.delay ?? num4(el2.dataset.countDelay, 0));
  const decimals = opts.decimals ?? num4(el2.dataset.countDecimals, String(to).split(".")[1]?.length ?? 0);
  const fmt2 = opts.format ?? ((n) => new Intl.NumberFormat(textLocale(el2), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(n));
  const stop = el2[COUNT_KEY];
  if (typeof stop === "function")
    stop();
  let raf = 0;
  let timer = 0;
  const settle2 = () => {
    el2.textContent = fmt2(to);
  };
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = () => {
    if (reduced || duration === 0 || from === to) {
      settle2();
      return;
    }
    let t0 = -1;
    const tick2 = (now) => {
      if (t0 < 0)
        t0 = now;
      const p = Math.min(1, Math.max(0, (now - t0) / duration));
      const eased = 1 - (1 - p) ** 3;
      el2.textContent = p >= 1 ? fmt2(to) : fmt2(from + (to - from) * eased);
      if (p < 1)
        raf = requestAnimationFrame(tick2);
    };
    el2.textContent = fmt2(from);
    raf = requestAnimationFrame(tick2);
  };
  const cancel = () => {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    if (el2[COUNT_KEY] === cancel)
      delete el2[COUNT_KEY];
  };
  el2[COUNT_KEY] = cancel;
  if (delay2 > 0)
    timer = setTimeout(start, delay2);
  else
    start();
  return cancel;
}
var PRESENTATION_NOT_INITIALIZED = "ddf$: presentation element is not initialized - load dist/components/presentation/presentation.js (or all.js) first";
function presentationScope(el2) {
  const mount = el2?.closest(".presentation") ?? (typeof document !== "undefined" ? defussQuery()(".presentation").get(0) ?? null : null);
  if (!mount)
    throw new Error("ddf$: no .presentation element found");
  const slides = () => defussQuery()(mount).find(":scope > [data-slide]").toArray();
  const apply = (index) => {
    const api = mount.api;
    if (!api)
      throw new Error(PRESENTATION_NOT_INITIALIZED);
    api.setState("default", { index });
    return coerceIndex(mount.dataset.currentSlide, index);
  };
  return {
    el: mount,
    slides,
    count: () => slides().length,
    index: () => coerceIndex(mount.dataset.currentSlide, 0),
    goTo: (index) => apply(clampIndex(index, slides().length)),
    next: () => apply(Math.min(slides().length - 1, coerceIndex(mount.dataset.currentSlide, 0) + 1)),
    prev: () => apply(Math.max(0, coerceIndex(mount.dataset.currentSlide, 0) - 1)),
    first: () => apply(0),
    last: () => apply(slides().length - 1),
    fullscreen: () => mount.hasAttribute("data-fullscreen"),
    toggleFullscreen: (on) => {
      const api = mount.api;
      if (!api)
        throw new Error(PRESENTATION_NOT_INITIALIZED);
      const want = on ?? !mount.hasAttribute("data-fullscreen");
      api.setState("fullscreen", { value: want });
      return want;
    }
  };
}
function installDdf(namespace) {
  const existing2 = Reflect.get(globalThis, "ddf$");
  if (existing2 !== void 0) {
    throw new Error("defuss-shadcn: globalThis.ddf$ is already defined - core installs the shared library exactly once");
  }
  Reflect.set(globalThis, "ddf$", namespace);
  return namespace;
}
var ANIM_NAMES = [
  "fadeIn",
  "fadeOut",
  "slideIn",
  "slideOut",
  "zoomIn",
  "zoomOut",
  "popIn",
  "popOut",
  "spinIn",
  "spinOut",
  "flipIn",
  "flipOut",
  "skewIn",
  "skewOut",
  "blurIn",
  "blurOut",
  "wipeIn",
  "wipeOut",
  "irisIn",
  "irisOut",
  "blocksIn",
  "blocksOut"
];
var DEFAULT_DURATION = 1500;
var DEFAULT_EASING = "cubic-bezier(0.16, 1, 0.3, 1)";
var DEFAULT_DISTANCE = "24px";
var DEFAULT_BLUR = "12px";
var DEFAULT_ANGLE = "12deg";
var DEFAULT_SPIN = "0.5turn";
var DEFAULT_ZOOM_SCALE = 0.8;
var DEFAULT_ORIGIN = "50% 50%";
var DEFAULT_BLOCKS = 5;
var DEFAULT_STAGGER = 90;
var DIRECTIONS = ["north", "south", "east", "west"];
function coerceDirection(value, fallback) {
  return DIRECTIONS.includes(value) ? value : fallback;
}
function offsetFor(direction, distance) {
  switch (direction) {
    case "north":
      return `translate(0px, calc(-1 * ${distance}))`;
    case "south":
      return `translate(0px, ${distance})`;
    case "west":
      return `translate(calc(-1 * ${distance}), 0px)`;
    case "east":
      return `translate(${distance}, 0px)`;
  }
}
function insetFor(direction) {
  switch (direction) {
    case "north":
      return "inset(0px 0px 100% 0px)";
    case "south":
      return "inset(100% 0px 0px 0px)";
    case "west":
      return "inset(0px 100% 0px 0px)";
    case "east":
      return "inset(0px 0px 0px 100%)";
  }
}
function animKeyframes(name, opts = {}, ctx = { baseOpacity: 1 }) {
  const direction = coerceDirection(opts.direction, "north");
  const distance = opts.distance ?? DEFAULT_DISTANCE;
  const origin = opts.origin ?? DEFAULT_ORIGIN;
  const base2 = ctx.baseOpacity;
  switch (name) {
    case "fadeIn":
      return [{ opacity: 0 }, { opacity: base2 }];
    case "fadeOut":
      return [{ opacity: base2 }, { opacity: 0 }];
    case "slideIn":
      return [
        { transform: offsetFor(direction, distance), opacity: 0 },
        { transform: "translate(0px, 0px)", opacity: base2 }
      ];
    case "slideOut":
      return [
        { transform: "translate(0px, 0px)", opacity: base2 },
        { transform: offsetFor(direction, distance), opacity: 0 }
      ];
    case "zoomIn":
      return [
        { transform: `scale(${opts.scale ?? DEFAULT_ZOOM_SCALE})`, opacity: 0, transformOrigin: origin },
        { transform: "scale(1)", opacity: base2, transformOrigin: origin }
      ];
    case "zoomOut":
      return [
        { transform: "scale(1)", opacity: base2, transformOrigin: origin },
        { transform: `scale(${opts.scale ?? DEFAULT_ZOOM_SCALE})`, opacity: 0, transformOrigin: origin }
      ];
    case "popIn":
      return [
        { transform: "scale(0.65)", opacity: 0, offset: 0 },
        { transform: "scale(1.07)", opacity: base2, offset: 0.65 },
        { transform: "scale(1)", opacity: base2, offset: 1 }
      ];
    case "popOut":
      return [
        { transform: "scale(1)", opacity: base2, offset: 0 },
        { transform: "scale(1.07)", opacity: base2, offset: 0.35 },
        { transform: "scale(0.65)", opacity: 0, offset: 1 }
      ];
    case "spinIn":
      return [
        { transform: `rotate(-${DEFAULT_SPIN})`, opacity: 0 },
        { transform: "rotate(0deg)", opacity: base2 }
      ];
    case "spinOut":
      return [
        { transform: "rotate(0deg)", opacity: base2 },
        { transform: `rotate(${DEFAULT_SPIN})`, opacity: 0 }
      ];
    case "flipIn": {
      const axis = direction === "north" || direction === "south" ? "rotateX" : "rotateY";
      const sign = direction === "north" || direction === "west" ? 1 : -1;
      return [
        { transform: `perspective(900px) ${axis}(${sign * 70}deg)`, opacity: 0 },
        { transform: `perspective(900px) ${axis}(0deg)`, opacity: base2 }
      ];
    }
    case "flipOut": {
      const axis = direction === "north" || direction === "south" ? "rotateX" : "rotateY";
      const sign = direction === "north" || direction === "west" ? -1 : 1;
      return [
        { transform: `perspective(900px) ${axis}(0deg)`, opacity: base2 },
        { transform: `perspective(900px) ${axis}(${sign * 70}deg)`, opacity: 0 }
      ];
    }
    case "skewIn": {
      const horizontal = direction === "east" || direction === "west";
      const axis = horizontal ? "skewX" : "skewY";
      const sign = direction === "west" || direction === "south" ? 1 : -1;
      return [
        { transform: `${axis}(calc(${sign} * ${DEFAULT_ANGLE}))`, opacity: 0 },
        { transform: `${axis}(0deg)`, opacity: base2 }
      ];
    }
    case "skewOut": {
      const horizontal = direction === "east" || direction === "west";
      const axis = horizontal ? "skewX" : "skewY";
      const sign = direction === "west" || direction === "south" ? -1 : 1;
      return [
        { transform: `${axis}(0deg)`, opacity: base2 },
        { transform: `${axis}(calc(${sign} * ${DEFAULT_ANGLE}))`, opacity: 0 }
      ];
    }
    case "blurIn":
      return [
        { filter: `blur(${DEFAULT_BLUR})`, opacity: 0 },
        { filter: "blur(0px)", opacity: base2 }
      ];
    case "blurOut":
      return [
        { filter: "blur(0px)", opacity: base2 },
        { filter: `blur(${DEFAULT_BLUR})`, opacity: 0 }
      ];
    case "wipeIn":
      return [{ clipPath: insetFor(direction) }, { clipPath: "inset(0px 0px 0px 0px)" }];
    case "wipeOut":
      return [{ clipPath: "inset(0px 0px 0px 0px)" }, { clipPath: insetFor(direction) }];
    case "irisIn":
      return [{ clipPath: `circle(0% at ${origin})` }, { clipPath: `circle(150% at ${origin})` }];
    case "irisOut":
      return [{ clipPath: `circle(150% at ${origin})` }, { clipPath: `circle(0% at ${origin})` }];
    default:
      throw new Error(`anim: "${name}" is composite - it has no element keyframes`);
  }
}
var instances = /* @__PURE__ */ new WeakMap();
var instanceFor = (el2, name) => instances.get(el2)?.get(name);
var reducedMotion = () => typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
function dropInstance(el2, name) {
  const map = instances.get(el2);
  if (!map)
    return;
  map.delete(name);
  if (map.size === 0)
    instances.delete(el2);
}
function storeInstance(el2, name, instance) {
  let map = instances.get(el2);
  if (!map) {
    map = /* @__PURE__ */ new Map();
    instances.set(el2, map);
  }
  map.set(name, instance);
}
function deriveState(animations) {
  if (animations.length === 0)
    return "idle";
  const states = animations.map((a) => a.playState);
  if (states.every((s) => s === "finished"))
    return "finished";
  if (states.every((s) => s === "paused"))
    return "paused";
  if (states.some((s) => s === "running" || s === "pending"))
    return "running";
  return "idle";
}
function bindScroll(animations, scroll, totalMs) {
  const axis = scroll.axis ?? "y";
  const target = scroll.target ?? "viewport";
  const [rangeFrom, rangeTo] = scroll.range ?? [0, 1];
  const supportsTimeline = !scroll.forceFallback && typeof globalThis.ScrollTimeline === "function";
  if (supportsTimeline) {
    const source = target === "viewport" ? document.scrollingElement ?? document.documentElement : target;
    const TimelineCtor = globalThis.ScrollTimeline;
    const timeline = new TimelineCtor({ source, axis: axis === "x" ? "inline" : "block" });
    for (const animation of animations) {
      animation.pause();
      animation.timeline = timeline;
      animation.play();
    }
    return () => {
      for (const animation of animations)
        animation.timeline = document.timeline;
    };
  }
  for (const animation of animations)
    animation.pause();
  const progress = () => {
    let p;
    if (target === "viewport") {
      const doc = document.documentElement;
      p = axis === "y" ? doc.scrollTop / Math.max(1, doc.scrollHeight - doc.clientHeight) : doc.scrollLeft / Math.max(1, doc.scrollWidth - doc.clientWidth);
    } else {
      p = axis === "y" ? target.scrollTop / Math.max(1, target.scrollHeight - target.clientHeight) : target.scrollLeft / Math.max(1, target.scrollWidth - target.clientWidth);
    }
    return rangeFrom + Math.min(1, Math.max(0, p)) * (rangeTo - rangeFrom);
  };
  const apply = () => {
    const time = progress() * totalMs;
    for (const animation of animations)
      animation.currentTime = time;
  };
  let queued = false;
  const onScroll = () => {
    if (queued)
      return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      apply();
    });
  };
  const listenTarget = target === "viewport" ? globalThis : target;
  listenTarget.addEventListener("scroll", onScroll, { passive: true });
  apply();
  return () => listenTarget.removeEventListener("scroll", onScroll);
}
function timingFor(opts, durationOverride) {
  return {
    duration: durationOverride ?? (reducedMotion() ? 1 : opts.duration ?? DEFAULT_DURATION),
    delay: reducedMotion() ? 0 : opts.delay ?? 0,
    easing: opts.easing ?? DEFAULT_EASING,
    fill: "both"
  };
}
function playBlocks(el2, name, opts) {
  const host = el2;
  const direction = coerceDirection(opts.direction, "north");
  const count = Math.max(1, Math.round(opts.blocks ?? DEFAULT_BLOCKS));
  const stagger = Math.max(0, opts.stagger ?? DEFAULT_STAGGER);
  const timing = timingFor(opts);
  const duration = timing.duration;
  const horizontal = direction === "east" || direction === "west";
  const authoredPosition = host.style.position;
  if (getComputedStyle(host).position === "static")
    host.style.position = "relative";
  const overlay = document.createElement("div");
  overlay.setAttribute("data-df-anim-blocks", "");
  overlay.setAttribute("aria-hidden", "true");
  Object.assign(overlay.style, {
    position: "absolute",
    inset: "0",
    display: "flex",
    flexDirection: horizontal ? "row" : "column",
    pointerEvents: "none",
    zIndex: "1",
    overflow: "hidden"
  });
  const animations = [];
  for (let i = 0; i < count; i++) {
    const block = document.createElement("div");
    Object.assign(block.style, {
      flex: "1 1 0%",
      background: opts.color ?? "currentColor",
      outline: `1px solid ${opts.color ?? "currentColor"}`,
      transformOrigin: horizontal ? direction === "west" ? "left" : "right" : direction === "north" ? "top" : "bottom"
    });
    overlay.append(block);
    const axis = horizontal ? "scaleX" : "scaleY";
    const index = name === "blocksIn" ? i : count - 1 - i;
    const keyframes = name === "blocksIn" ? [{ transform: `${axis}(0)` }, { transform: `${axis}(1)` }] : [{ transform: `${axis}(1)` }, { transform: `${axis}(0)` }];
    animations.push(block.animate(keyframes, { ...timing, delay: timing.delay + index * stagger }));
  }
  host.append(overlay);
  const cleanup = () => {
    overlay.remove();
    host.style.position = authoredPosition;
  };
  if (name === "blocksOut") {
    Promise.all(animations.map((a) => a.finished.catch(() => {
      return;
    }))).then(() => {
      if (instanceFor(el2, name)?.cleanup)
        cleanup();
    });
  }
  return {
    animations,
    cleanup,
    totalMs: timing.delay + (count - 1) * stagger + duration
  };
}
function playAnim(name, el2, opts = {}) {
  if (!ANIM_NAMES.includes(name)) {
    throw new Error(`anim: unknown animation "${name}" (supported: ${ANIM_NAMES.join(", ")})`);
  }
  resetAnim(name, el2);
  const composite = name === "blocksIn" || name === "blocksOut";
  const timing = timingFor(opts);
  let animations;
  let cleanup = null;
  let totalMs;
  if (composite) {
    const built = playBlocks(el2, name, opts);
    animations = built.animations;
    cleanup = built.cleanup;
    totalMs = built.totalMs;
  } else {
    const ctx = { baseOpacity: Number(getComputedStyle(el2).opacity) || 1 };
    animations = [el2.animate(animKeyframes(name, opts, ctx), timing)];
    totalMs = timing.delay + timing.duration;
  }
  let unbind = null;
  if (opts.scroll)
    unbind = bindScroll(animations, opts.scroll, totalMs);
  const instance = {
    animations,
    unbind,
    cleanup,
    finished: Promise.all(animations.map((a) => a.finished.catch(() => {
      return;
    }))).then(() => {
      return;
    })
  };
  storeInstance(el2, name, instance);
  return {
    finished: instance.finished,
    pause: () => animations.forEach((a) => a.pause()),
    resume: () => animations.forEach((a) => a.play()),
    finish: () => animations.forEach((a) => a.finish()),
    reset: () => resetAnim(name, el2),
    state: () => deriveState(animations)
  };
}
function resetAnim(name, el2) {
  const instance = instanceFor(el2, name);
  if (!instance)
    return;
  for (const animation of instance.animations)
    animation.cancel();
  instance.unbind?.();
  instance.cleanup?.();
  dropInstance(el2, name);
}
function channelFor(name) {
  return {
    play: (el2, opts) => playAnim(name, el2, opts),
    pause: (el2) => instanceFor(el2, name)?.animations.forEach((a) => a.pause()),
    resume: (el2) => instanceFor(el2, name)?.animations.forEach((a) => a.play()),
    finish: (el2) => instanceFor(el2, name)?.animations.forEach((a) => a.finish()),
    reset: (el2) => resetAnim(name, el2),
    state: (el2) => {
      const instance = instanceFor(el2, name);
      return instance ? deriveState(instance.animations) : "idle";
    }
  };
}
var anim = Object.freeze(Object.assign(Object.fromEntries(ANIM_NAMES.map((name) => [name, channelFor(name)])), { names: ANIM_NAMES }));
var RUNTIME_ATTRS = ["data-init", "data-api", "data-state-name"];
var AUTHORED = /* @__PURE__ */ new WeakMap();
var inert = null;
function captureAuthored(root) {
  inert ??= document.implementation.createHTMLDocument("");
  const copy = inert.importNode(root, true);
  const live2 = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  const twin = document.createTreeWalker(copy, NodeFilter.SHOW_ELEMENT);
  for (let a = live2.currentNode, b = twin.currentNode; a && b; a = live2.nextNode(), b = twin.nextNode())
    if (!AUTHORED.has(a))
      AUTHORED.set(a, b);
}
function elementModel(el2, runtimeAttrs = []) {
  const skip = /* @__PURE__ */ new Set([...RUNTIME_ATTRS, ...runtimeAttrs]);
  const src = AUTHORED.get(el2) ?? el2;
  return {
    tag: src.localName,
    attrs: Array.from(src.attributes).filter((a) => !skip.has(a.name)).map((a) => [a.name, a.value]),
    html: defussQuery()(src).html() ?? ""
  };
}
function settleTemplates(root, markup) {
  if (!markup.includes("<template"))
    return;
  const $ = defussQuery();
  const parsed = $(new DOMParser().parseFromString(markup, "text/html").body).find("template").toArray();
  $(root).find("template").toArray().forEach((t, i) => {
    if (parsed[i])
      t.content.replaceChildren(document.importNode(parsed[i].content, true));
  });
}
function renderModel(model2, apply) {
  const $ = defussQuery();
  const node = $(`<${model2.tag}></${model2.tag}>`);
  for (const [name, value] of model2.attrs)
    node.attr(name, value);
  node.html(model2.html);
  const host = $("<div></div>").append(node);
  const el2 = node.get(0);
  if (el2)
    settleTemplates(el2, model2.html);
  if (el2 && apply)
    apply(el2);
  return host.html() ?? "";
}
var INTERNAL = /* @__PURE__ */ Symbol.for("defuss-store.internal.v1");
function installInternal(store, api) {
  Object.defineProperty(store, INTERNAL, { value: api });
}
function internalOf(store) {
  const api = store[INTERNAL];
  if (!api)
    throw new TypeError("Expected a defuss-store v1 protocol store");
  return api;
}
function reportError(error) {
  try {
    console.error(error);
  } catch {
  }
}
function isContainer(value) {
  return typeof value === "object" && value !== null && (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
var own = (value, key) => Object.hasOwn(value, key);
function parsePath(path) {
  if (typeof path !== "string" || !path)
    throw new TypeError("A nonempty path is required");
  const invalid = () => new TypeError(`Invalid path: ${path}`);
  const keys2 = [];
  for (let i = 0; i < path.length; ) {
    const bracket = path[i] === "[";
    const start = bracket ? ++i : i;
    let index = 0;
    let canonical = true;
    for (let code; i < path.length && (code = path.charCodeAt(i)) !== 46 && code !== 91 && code !== 93; i++) {
      canonical &&= code > 47 && code < 58 && (i === start || index > 0);
      index = index * 10 + code - 48;
    }
    if (i === start || bracket && (!canonical || path[i++] !== "]"))
      throw invalid();
    if (canonical) {
      if (index > 4294967294)
        throw new RangeError("Array index out of range");
      keys2.push(index);
    } else {
      const key = path.slice(start, i);
      if (key === "__proto__" || key === "prototype" || key === "constructor")
        throw new TypeError(`Unsafe path segment: ${key}`);
      keys2.push(key);
    }
    if (path[i] === ".") {
      if (++i === path.length || path[i] === "[")
        throw invalid();
    } else if (i < path.length && path[i] !== "[")
      throw invalid();
  }
  return keys2;
}
function getByPath(value, path) {
  for (const key of parsePath(path)) {
    if (Object(value) !== value || !own(value, key))
      return;
    value = value[key];
  }
  return value;
}
function setByPath(root, path, next) {
  const keys2 = parsePath(path);
  const deleting = next === void 0;
  function visit(current2, depth) {
    const key = keys2[depth];
    if (!isContainer(current2)) {
      if (current2 != null)
        throw new TypeError("Path updates require plain objects or arrays");
      if (deleting)
        return current2;
      current2 = typeof key === "number" ? [] : {};
    }
    const source = current2;
    const array2 = Array.isArray(source);
    if (array2 && typeof key !== "number")
      throw new TypeError("Array paths require nonnegative indices");
    const exists = own(source, key);
    if (!exists && deleting)
      return current2;
    const old = exists ? source[key] : void 0;
    const leaf = depth === keys2.length - 1;
    const updated = leaf ? next : visit(old, depth + 1);
    if (Object.is(old, updated) && (!deleting || !leaf))
      return current2;
    const copy = array2 ? source.slice() : { ...source, [key]: updated };
    if (leaf && deleting) {
      if (array2)
        copy.splice(key, 1);
      else
        delete copy[key];
    } else if (array2) {
      if (exists)
        copy[key] = updated;
      else
        Object.defineProperty(copy, key, { value: updated, enumerable: true, configurable: true, writable: true });
    }
    return copy;
  }
  return visit(root, 0);
}
function createStore(initial, options = {}) {
  const equals = options.equals ?? Object.is;
  let value = initial;
  let destroyed = false;
  let revision = 0;
  let draining = false;
  const listeners = /* @__PURE__ */ new Set();
  let snapshot2;
  const cleanups = /* @__PURE__ */ new Set();
  const queue = [];
  function alive() {
    if (destroyed)
      throw new Error("Store is destroyed");
  }
  function observe(listener) {
    alive();
    const registration = { listener, active: true };
    listeners.add(registration);
    snapshot2 = void 0;
    return () => {
      registration.active = false;
      if (listeners.delete(registration))
        snapshot2 = void 0;
    };
  }
  function commit(next, path, origin) {
    alive();
    if (equals(value, next))
      return;
    const previous = value;
    value = next;
    ++revision;
    if (!listeners.size)
      return;
    queue.push({ value, previous, path, origin, revision, listeners: snapshot2 ??= [...listeners] });
    if (draining)
      return;
    draining = true;
    const errors = [];
    try {
      for (let index = 0; index < queue.length; index++) {
        const entry = queue[index];
        for (const registration of entry.listeners) {
          if (!registration.active)
            continue;
          try {
            registration.listener(entry);
          } catch (error) {
            errors.push(error);
          }
        }
      }
    } finally {
      queue.length = 0;
      draining = false;
    }
    if (errors.length)
      throw new AggregateError(errors, "Store listeners failed after state committed");
  }
  function subscribe(select2, listener, options2 = {}) {
    alive();
    if (typeof listener !== "function") {
      options2 = listener ?? {};
      listener = select2;
      select2 = void 0;
    }
    const notify = listener;
    const compare2 = options2.equals ?? Object.is;
    let selected = select2?.(value);
    const off = observe((change) => {
      let next = change.value;
      let old = change.previous;
      if (select2) {
        next = select2(change.value);
        if (compare2(selected, next))
          return;
        old = selected;
        selected = next;
      }
      notify(next, old, change.path);
    });
    try {
      if (options2.immediate)
        notify(select2 ? selected : value, void 0, void 0);
    } catch (error) {
      off();
      throw error;
    }
    return off;
  }
  const store = {
    get value() {
      return value;
    },
    get destroyed() {
      return destroyed;
    },
    get: (path) => path ? getByPath(value, path) : value,
    getRaw: () => value,
    set(pathOrValue, next) {
      alive();
      if (arguments.length === 1)
        commit(pathOrValue);
      else if (arguments.length === 2 && typeof pathOrValue === "string")
        commit(setByPath(value, pathOrValue, next), pathOrValue);
      else
        throw new TypeError("set expects a value or a string path and value");
    },
    setRaw: (next) => commit(next),
    update(updater) {
      alive();
      commit(updater(value));
    },
    remove(path) {
      alive();
      commit(setByPath(value, path, void 0), path);
    },
    reset(next) {
      commit(arguments.length ? next : initial);
    },
    subscribe,
    onDestroy(cleanup) {
      alive();
      cleanups.add(cleanup);
      return () => {
        cleanups.delete(cleanup);
      };
    },
    destroy() {
      if (destroyed)
        return;
      destroyed = true;
      for (const registration of listeners)
        registration.active = false;
      listeners.clear();
      snapshot2 = void 0;
      const errors = [];
      for (const cleanup of cleanups) {
        cleanups.delete(cleanup);
        try {
          cleanup();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length)
        throw new AggregateError(errors, "Store cleanup failed");
    }
  };
  installInternal(store, { set: (next, origin) => commit(next, void 0, origin), observe, revision: () => revision });
  return store;
}
function computed(inputs, project, options) {
  const sources = Array.isArray(inputs) ? inputs : [inputs];
  if (sources.some((source) => source.destroyed))
    throw new Error("Computed source is destroyed");
  const calculate = () => project(...sources.map((source) => source.value));
  const target = createStore(calculate(), options);
  const releases = [];
  target.onDestroy(() => {
    for (const release2 of releases.splice(0))
      release2();
  });
  try {
    for (const source of new Set(sources)) {
      releases.push(source.subscribe(() => target.setRaw(calculate())));
      releases.push(source.onDestroy(() => target.destroy()));
    }
  } catch (error) {
    target.destroy();
    throw error;
  }
  return {
    get value() {
      return target.value;
    },
    get destroyed() {
      return target.destroyed;
    },
    get: target.get,
    getRaw: target.getRaw,
    subscribe: target.subscribe,
    onDestroy: target.onDestroy,
    destroy: target.destroy
  };
}
var jsonEquals = (a, b) => JSON.stringify(a) === JSON.stringify(b);
var entries = /* @__PURE__ */ new WeakMap();
function sameState(a, b) {
  if (a === b)
    return true;
  if (!a || !b || a.name !== b.name)
    return false;
  try {
    return JSON.stringify(a.config) === JSON.stringify(b.config);
  } catch {
    return a.config === b.config;
  }
}
function entryOf(el2, api) {
  const entry = entries.get(el2);
  if (entry)
    return entry;
  bindComponent(el2, api);
  return entries.get(el2);
}
function quietly(entry, next) {
  entry.recorded.add(next);
  entry.store.set(next);
}
function applyAndRecord(el2, entry, next, previous, incoming = next.config) {
  entry.observer?.takeRecords();
  const result = entry.spec.apply(el2, next, previous, incoming);
  const named = entry.observer?.takeRecords().some((r) => r.attributeName === "data-state-name") && el2.dataset.stateName;
  quietly(entry, named && entry.spec.states.includes(named) ? { name: named, config: next.config } : { ...next });
  if (result && typeof result.then === "function") {
    const pending = Promise.resolve(result).then(() => {
      if (entries.get(el2) === entry)
        sync(el2, entry);
    }, () => {
      if (entries.get(el2) === entry)
        sync(el2, entry);
    });
    entry.pending = pending;
  }
  return result;
}
function sync(el2, entry) {
  const current2 = entry.store.value;
  const read = entry.spec.read ? entry.spec.read(el2, current2) : { name: el2.dataset.stateName || current2.name, config: current2.config };
  if (!sameState(read, current2))
    quietly(entry, read);
}
function componentState(spec) {
  const validate = (name) => {
    if (!spec.states.includes(name)) {
      throw new Error(`${spec.component}: unknown state "${name}" (supported: ${spec.states.join(", ")})`);
    }
  };
  const api = {
    setState(el2, name, config = {}) {
      validate(name);
      const entry = entryOf(el2, api);
      const previous = entry.store.value;
      const next = { name, config: spec.mergeConfig ? { ...previous.config, ...config } : config };
      const result = applyAndRecord(el2, entry, next, previous, config);
      sync(el2, entry);
      return result;
    },
    getState(el2) {
      const entry = entryOf(el2, api);
      sync(el2, entry);
      return { ...entry.store.value, model: entry.model };
    },
    render(state2) {
      return renderModel(state2.model, (copy) => spec.markup?.(copy, state2));
    },
    store(el2) {
      return entryOf(el2, api).store;
    },
    commit(el2, name, config) {
      validate(name);
      const entry = entryOf(el2, api);
      const next = { name, config: config ?? entry.store.value.config };
      if (!sameState(next, entry.store.value))
        quietly(entry, next);
    }
  };
  api.spec = spec;
  return api;
}
function unbindComponent(el2) {
  const entry = entries.get(el2);
  if (!entry)
    return;
  entries.delete(el2);
  entry.observer?.disconnect();
  entry.unlisten?.();
  entry.store.destroy();
  const host = el2;
  if (host.store === entry.store)
    delete host.store;
}
function bindComponent(el2, api, initial) {
  const spec = api.spec;
  const known = entries.get(el2);
  if (known?.bound)
    return known.bound;
  const start = initial ?? { name: el2.dataset.stateName || "default", config: {} };
  const store = createStore(start, { equals: sameState });
  const entry = { store, model: elementModel(el2), recorded: /* @__PURE__ */ new WeakSet(), spec, queued: false };
  entries.set(el2, entry);
  const host = el2;
  store.subscribe((next, previous) => {
    if (host.dataset.stateName !== next.name)
      host.dataset.stateName = next.name;
    if (!previous || entry.recorded.has(next))
      return;
    if (store.value !== next)
      return;
    if (!spec.states.includes(next.name))
      throw new Error(`${spec.component}: unknown state "${next.name}"`);
    applyAndRecord(host, entry, next, previous);
    sync(host, entry);
  }, { immediate: true });
  const later = () => {
    if (entry.queued)
      return;
    entry.queued = true;
    queueMicrotask(() => {
      entry.queued = false;
      if (entries.get(el2) === entry && !store.destroyed)
        sync(host, entry);
    });
  };
  for (const type of spec.events ?? [])
    host.addEventListener(type, later);
  entry.unlisten = () => {
    for (const type of spec.events ?? [])
      host.removeEventListener(type, later);
  };
  entry.observer = new MutationObserver((records) => {
    if (records.some((r) => r.attributeName !== "data-init"))
      later();
  });
  entry.observer.observe(host, { attributes: true, subtree: true });
  const bound = {
    setState: (name, config) => api.setState(el2, name, config),
    getState: () => api.getState(el2),
    render: (state2) => api.render(state2 ?? api.getState(el2)),
    settled: async () => {
      let seen;
      while (entry.pending && entry.pending !== seen) {
        seen = entry.pending;
        await seen;
      }
    }
  };
  entry.bound = bound;
  Object.assign(el2, { api: bound, store });
  return bound;
}
function assertJsonValue(value) {
  const active2 = [];
  function visit(item) {
    if (item === null || typeof item === "string" || typeof item === "boolean")
      return;
    if (typeof item === "number" && Number.isFinite(item) && !Object.is(item, -0))
      return;
    if (typeof item !== "object")
      throw new TypeError("Value is not lossless JSON data");
    if (active2.includes(item))
      throw new TypeError("Cyclic values cannot be persisted as JSON");
    if (!isContainer(item))
      throw new TypeError("JSON persistence requires plain objects or arrays");
    const array2 = Array.isArray(item);
    const keys2 = Reflect.ownKeys(item);
    if (array2 && keys2.length !== item.length + 1)
      throw new TypeError("Sparse or extended arrays are not JSON data");
    let extra = false;
    active2.push(item);
    for (const key of keys2) {
      if (array2 && key === "length") {
        extra = true;
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (typeof key === "symbol" || !descriptor.enumerable || !("value" in descriptor)) {
        throw new TypeError("JSON data cannot contain symbols, accessors or hidden properties");
      }
      if (extra)
        throw new TypeError("Extended arrays are not JSON data");
      visit(descriptor.value);
    }
    active2.pop();
  }
  visit(value);
}
var jsonCodec = {
  encode(value) {
    assertJsonValue(value);
    return JSON.stringify(value);
  },
  decode(serialized) {
    const value = JSON.parse(serialized);
    assertJsonValue(value);
    return value;
  }
};
function createMemoryStorage() {
  const cache = /* @__PURE__ */ new Map();
  return {
    get length() {
      return cache.size;
    },
    key(index) {
      return Number.isInteger(index) && index >= 0 ? [...cache.keys()][index] ?? null : null;
    },
    getItem: (key) => cache.get(String(key)) ?? null,
    setItem: (key, value) => {
      cache.set(String(key), String(value));
    },
    removeItem: (key) => {
      cache.delete(String(key));
    },
    clear: () => {
      cache.clear();
    }
  };
}
function createWebStorage(area, options = {}) {
  if (area !== "local" && area !== "session")
    throw new TypeError("Storage area must be local or session");
  let backend;
  let host;
  function resolve3() {
    if (backend)
      return backend;
    try {
      const browser = globalThis.window;
      const storage = browser?.document && browser[`${area}Storage`];
      if (!storage)
        throw new Error("Browser Web Storage is unavailable");
      host = browser;
      backend = storage;
    } catch (error) {
      if (!options.fallback)
        throw error;
      backend = options.fallback;
      try {
        options.onUnavailable?.(error);
      } catch (reportingError) {
        reportError(reportingError);
      }
    }
    return backend;
  }
  return {
    getItem: (key) => resolve3().getItem(key),
    setItem: (key, value) => resolve3().setItem(key, value),
    removeItem: (key) => resolve3().removeItem(key),
    subscribe(listener) {
      const storage = resolve3();
      const browser = host;
      if (!browser) {
        if (!storage.subscribe)
          throw new Error("Selected fallback does not support storage synchronization");
        return storage.subscribe(listener);
      }
      const handle = (event) => {
        if (event.storageArea === storage)
          listener({ key: event.key });
      };
      browser.addEventListener("storage", handle);
      return () => browser.removeEventListener("storage", handle);
    }
  };
}
var format = "defuss-store";
var validVersion = (value) => Number.isSafeInteger(value) && value >= 0;
function attachPersistence(store, options) {
  const api = internalOf(store);
  if (store.destroyed)
    throw new Error("Store is destroyed");
  if (api.persistence)
    throw new Error("Store already has an attached persistence controller");
  if (typeof options.key !== "string" || !validVersion(options.version) || typeof options.validate !== "function") {
    throw new TypeError("Persistence requires a string key, nonnegative schema version and validator");
  }
  if (options.legacyVersion !== void 0 && !validVersion(options.legacyVersion))
    throw new TypeError("Invalid legacyVersion");
  const mode = options.hydrate ?? "immediate";
  if (!["immediate", "manual", "skip"].includes(mode))
    throw new TypeError("Invalid hydration mode");
  if (options.sync && !options.storage.subscribe)
    throw new TypeError("Storage backend does not support synchronization");
  const codec = options.codec ?? jsonCodec;
  const origin = {};
  let phase2 = mode === "skip" ? "active" : "paused";
  let dirty = true;
  let hasStoredValue = false;
  let lastError;
  let acceptedBytes;
  const releases = [];
  const dead = () => phase2 === "destroyed";
  function alive() {
    if (dead())
      throw new Error("Persistence controller is destroyed");
  }
  function fail(operation, error, pause = false) {
    if (dead())
      return false;
    lastError = { operation, key: options.key, error };
    dirty = true;
    if (pause)
      phase2 = "paused";
    try {
      if (options.onError)
        options.onError(lastError);
      else
        reportError(lastError);
    } catch (reportingError) {
      reportError(reportingError);
    }
    return false;
  }
  function settle2(bytes, stale) {
    acceptedBytes = bytes;
    hasStoredValue = bytes !== null;
    dirty = stale;
    lastError = void 0;
    phase2 = "active";
    return true;
  }
  function write() {
    alive();
    const value = store.value;
    const revision = api.revision();
    let step = "validate";
    let bytes;
    try {
      if (!options.validate(value))
        throw new TypeError("Current state failed persistence validation");
      step = "encode";
      const envelope2 = { format, formatVersion: 1, version: options.version, value };
      bytes = codec.encode(envelope2);
      if (typeof bytes !== "string")
        throw new TypeError("Codec must encode to a string");
      if (api.revision() !== revision || dead())
        return false;
      step = "write";
      options.storage.setItem(options.key, bytes);
    } catch (error) {
      return fail(step, error);
    }
    return dead() || settle2(bytes, api.revision() !== revision);
  }
  function read(remote = false) {
    alive();
    let step = "read";
    let raw;
    let value;
    let stale = false;
    try {
      raw = options.storage.getItem(options.key);
      if (dead())
        return false;
      if (raw === null)
        return settle2(null, true);
      if (typeof raw !== "string")
        throw new TypeError("Storage getItem must return string or null");
      hasStoredValue = true;
      if (remote && raw === acceptedBytes && !dirty && phase2 === "active")
        return true;
      step = "decode";
      const decoded = codec.decode(raw);
      step = "version";
      let version;
      if (typeof decoded === "object" && decoded?.format === format && !Array.isArray(decoded)) {
        if (decoded.formatVersion !== 1 || !validVersion(decoded.version) || !Object.hasOwn(decoded, "value")) {
          throw new TypeError("Unsupported or malformed persistence envelope");
        }
        version = decoded.version;
        value = decoded.value;
      } else if (options.legacyVersion !== void 0) {
        stale = true;
        version = options.legacyVersion;
        value = decoded;
      } else
        throw new TypeError("Expected a defuss-store envelope; raw data needs legacyVersion");
      if (version > options.version)
        throw new Error("Stored schema is newer than this application");
      if (version !== options.version) {
        stale = true;
        step = "migrate";
        if (!options.migrate)
          throw new Error("Schema migration is required");
        value = options.migrate(value, version);
      }
      step = "validate";
      if (!options.validate(value))
        throw new TypeError("Stored state failed validation");
    } catch (error) {
      return fail(step, error, true);
    }
    if (dead())
      return false;
    const revision = api.revision();
    settle2(raw, stale);
    try {
      api.set(value, origin);
    } catch (error) {
      return fail("notify", error);
    }
    if (acceptedBytes === raw && api.revision() <= revision + 1 && !Object.is(store.value, value))
      dirty = true;
    return true;
  }
  const controller = {
    rehydrate: () => read(),
    flush: () => write(),
    clear() {
      alive();
      try {
        options.storage.removeItem(options.key);
      } catch (error) {
        return fail("remove", error);
      }
      return dead() || settle2(null, true);
    },
    status: () => ({ phase: phase2, dirty, hasStoredValue, ...lastError ? { lastError } : {} }),
    destroy() {
      if (dead())
        return;
      phase2 = "destroyed";
      if (api.persistence === controller)
        delete api.persistence;
      const errors = [];
      for (const release2 of releases.splice(0)) {
        try {
          release2();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length)
        throw new AggregateError(errors, "Persistence cleanup failed");
    }
  };
  api.persistence = controller;
  try {
    releases.push(api.observe((change) => {
      if (change.origin === origin)
        return;
      dirty = true;
      if (phase2 === "active" && change.revision === api.revision())
        write();
    }));
    releases.push(store.onDestroy(() => controller.destroy()));
    if (options.sync)
      releases.push(options.storage.subscribe((change) => {
        if (!dead() && (mode !== "manual" || acceptedBytes !== void 0) && (change.key === null || change.key === options.key))
          read(true);
      }));
    if (mode === "immediate")
      read();
  } catch (error) {
    controller.destroy();
    throw error;
  }
  return controller;
}
var areas = {};
var inMemory = /* @__PURE__ */ new Set();
function storageOf(area) {
  return areas[area] ??= createWebStorage(area, {
    fallback: createMemoryStorage(),
    onUnavailable: () => inMemory.add(area)
  });
}
function storageAvailable(area = "local") {
  try {
    storageOf(area).getItem("defuss-store:probe");
  } catch {
    return false;
  }
  return !inMemory.has(area);
}
function sameShape(initial) {
  const check = (model2, value) => {
    if (model2 === null)
      return value === null;
    if (Array.isArray(model2))
      return Array.isArray(value);
    if (typeof model2 === "object") {
      if (typeof value !== "object" || value === null || Array.isArray(value))
        return false;
      return Object.keys(model2).every((k) => k in value && check(model2[k], value[k]));
    }
    return typeof value === typeof model2;
  };
  return (value) => check(initial, value);
}
function adoptingCodec(legacyVersion) {
  return {
    encode: (value) => jsonCodec.encode(value),
    decode: (serialized) => {
      let parsed;
      try {
        parsed = jsonCodec.decode(serialized);
      } catch {
        return { format: "defuss-store", formatVersion: 1, version: legacyVersion, value: serialized };
      }
      const isEnvelope = typeof parsed === "object" && parsed !== null && parsed.format === "defuss-store";
      return isEnvelope ? parsed : { format: "defuss-store", formatVersion: 1, version: legacyVersion, value: parsed };
    }
  };
}
var WRITE_EVENT = "defuss-store-write";
var peerSeq = 0;
var controllers = /* @__PURE__ */ new WeakMap();
var controllerOf = (store) => controllers.get(store);
function reload(store) {
  return controllerOf(store)?.rehydrate() ?? false;
}
function forget(store) {
  return controllerOf(store)?.clear() ?? false;
}
function persistOk(store) {
  const status = controllerOf(store)?.status();
  return !!status && status.phase === "active" && !status.lastError;
}
function persisted(key, initial, options = {}) {
  const store = createStore(initial, { equals: jsonEquals });
  const area = options.storage ? null : options.area ?? "local";
  const controller = attachPersistence(store, {
    key,
    storage: options.storage ?? storageOf(area),
    version: options.version ?? 1,
    validate: options.validate ?? sameShape(initial),
    sync: options.sync ?? false,
    codec: adoptingCodec(options.migrate ? 0 : options.version ?? 1),
    ...options.migrate ? { migrate: (old, from) => from === 0 ? options.migrate(old) : old } : {},
    onError: options.onError ?? (() => {
    })
  });
  controllers.set(store, controller);
  store.subscribe(() => {
    if (controller.status().phase === "paused")
      controller.flush();
  });
  const doc = globalThis.document;
  if (doc && area) {
    const id = ++peerSeq + ":" + Math.random();
    let reading = false;
    store.subscribe(() => {
      if (!reading)
        doc.dispatchEvent(new CustomEvent(WRITE_EVENT, { detail: { area, key, id } }));
    });
    const onPeerWrite = (e) => {
      const d = e.detail;
      if (!d || d.id === id || d.area !== area || d.key !== key || store.destroyed)
        return;
      reading = true;
      try {
        controller.rehydrate();
      } finally {
        reading = false;
      }
    };
    doc.addEventListener(WRITE_EVENT, onPeerWrite);
    store.onDestroy(() => doc.removeEventListener(WRITE_EVENT, onPeerWrite));
  }
  return store;
}
function viewPersistence(el2, kind, fallbackId, config = {}) {
  const area = config.area ?? el2.dataset.persist ?? "session";
  if (area === "none")
    return null;
  const path = globalThis.location?.pathname ?? "";
  const prefix = config.prefix ?? el2.dataset.persistPrefix ?? `defuss-shadcn:${path}`;
  const key = config.key ?? el2.dataset.persistKey ?? `${prefix}:${kind}:${el2.id || fallbackId}`;
  return { area: area === "local" ? "local" : "session", key };
}
var forbidden = /* @__PURE__ */ new Set(["__proto__", "prototype", "constructor"]);
function fieldParts(field) {
  if (typeof field !== "string" || !field)
    throw new TypeError("Dataview field must be a non-empty dot path.");
  const parts2 = field.split(".");
  if (parts2.some((part) => !part || forbidden.has(part)))
    throw new TypeError(`Invalid or unsafe Dataview field: ${field}`);
  return parts2;
}
function compileAccessor(field) {
  const parts2 = fieldParts(field);
  if (parts2.length === 1)
    return (row) => typeof row === "object" && row !== null && Object.hasOwn(row, field) ? row[field] : void 0;
  const own2 = (value, key) => typeof value === "object" && value !== null && Object.hasOwn(value, key) ? value[key] : void 0;
  const [a, b, c, d] = parts2;
  if (parts2.length === 2)
    return (row) => own2(own2(row, a), b);
  if (parts2.length === 3)
    return (row) => own2(own2(own2(row, a), b), c);
  if (parts2.length === 4)
    return (row) => own2(own2(own2(own2(row, a), b), c), d);
  return (row) => {
    let current2 = row;
    for (const part of parts2) {
      if (typeof current2 !== "object" || current2 === null || !Object.hasOwn(current2, part))
        return;
      current2 = current2[part];
    }
    return current2;
  };
}
function setField(row, field, value) {
  const parts2 = fieldParts(field);
  const ancestors = [];
  let current2 = row;
  for (const part of parts2) {
    if (current2 === void 0 || current2 === null)
      current2 = /^(0|[1-9]\d*)$/.test(part) ? [] : {};
    if (typeof current2 !== "object" || current2 !== row && !Array.isArray(current2) && Object.getPrototypeOf(current2) !== Object.prototype && Object.getPrototypeOf(current2) !== null) {
      throw new TypeError("Parent paths require plain objects or arrays.");
    }
    if (Array.isArray(current2) && (!/^(0|[1-9]\d*)$/.test(part) || Number(part) > 4294967294))
      throw new TypeError("Array paths require valid nonnegative indices.");
    const container = current2;
    ancestors.push(container);
    current2 = Object.hasOwn(container, part) ? container[part] : void 0;
  }
  if (Object.is(current2, value))
    return row;
  let next = value;
  for (let index = parts2.length - 1; index >= 0; index--) {
    const original = ancestors[index];
    const copy = Array.isArray(original) ? original.slice() : { ...original };
    Object.defineProperty(copy, parts2[index], { value: next, enumerable: true, configurable: true, writable: true });
    next = copy;
  }
  return next;
}
var details = /* @__PURE__ */ new WeakMap();
function registerQueryDetails(query, value) {
  details.set(query, value);
}
function idKey(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string" || typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  const active2 = /* @__PURE__ */ new Set();
  function encode(item) {
    if (item === null || typeof item === "boolean" || typeof item === "string")
      return JSON.stringify(item);
    if (typeof item === "number" && Number.isFinite(item))
      return JSON.stringify(item);
    if (typeof item !== "object" || item === null)
      throw new TypeError("Dataview identifiers must be finite JSON values.");
    if (active2.has(item))
      throw new TypeError("Dataview identifiers cannot contain cycles.");
    const array2 = Array.isArray(item);
    if (!array2 && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) {
      throw new TypeError("Dataview identifiers require plain JSON objects.");
    }
    const ownKeys = Reflect.ownKeys(item);
    if (array2 && ownKeys.length !== item.length + 1)
      throw new TypeError("Sparse or extended arrays are not JSON identifiers.");
    const values = /* @__PURE__ */ new Map();
    for (const key of ownKeys) {
      if (array2 && key === "length")
        continue;
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (typeof key !== "string" || !descriptor.enumerable || !("value" in descriptor))
        throw new TypeError("Invalid JSON identifier property.");
      if (array2 && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= item.length))
        throw new TypeError("Invalid JSON identifier array index.");
      values.set(key, descriptor.value);
    }
    active2.add(item);
    try {
      if (array2)
        return "[" + Array.from({ length: item.length }, (_, index) => encode(values.get(String(index)))).join(",") + "]";
      return "{" + [...values.keys()].sort().map((key) => JSON.stringify(key) + ":" + encode(values.get(key))).join(",") + "}";
    } finally {
      active2.delete(item);
    }
  }
  return encode(value);
}
function uniqueIds(values) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const value of values) {
    const key = idKey(value);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(JSON.parse(key));
    }
  }
  return result;
}
var rowIdKey = (value) => value == null ? void 0 : idKey(value);
function selectionKey(value) {
  try {
    return rowIdKey(value);
  } catch (error) {
    if (error instanceof TypeError)
      return;
    throw error;
  }
}
function bytesOf(value) {
  if (value instanceof ArrayBuffer)
    return new Uint8Array(value);
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return;
}
var invalidValue = (value) => value == null || typeof value === "number" && Number.isNaN(value) || value instanceof Date && Number.isNaN(value.getTime());
var rank = (v) => v == null ? 9 : invalidValue(v) ? 8 : typeof v === "boolean" ? 0 : typeof v === "number" ? 1 : typeof v === "bigint" ? 2 : typeof v === "string" ? 3 : v instanceof Date ? 4 : v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? 5 : Array.isArray(v) ? 6 : 7;
var CYCLE = "An array that contains itself cannot be compared or used as a key.";
var open = [];
function enter(a, b) {
  if (open.includes(a) || open.includes(b))
    throw new TypeError(CYCLE);
  open.push(a, b);
}
function normalizeSemantics(options) {
  createValueOperations(options);
  const copy = {};
  if (options.equality !== void 0)
    copy.equality = options.equality;
  if (options.strings !== void 0)
    copy.strings = options.strings;
  if (options.locale !== void 0)
    copy.locale = Array.isArray(options.locale) ? Object.freeze([...options.locale]) : options.locale;
  if (options.collatorOptions !== void 0)
    copy.collatorOptions = Object.freeze({ ...options.collatorOptions });
  return Object.freeze(copy);
}
function createValueOperations(options = {}) {
  if (options === null || typeof options !== "object" || Array.isArray(options))
    throw new TypeError("semantics must be an object.");
  if (options.equality !== void 0 && !["value", "identity"].includes(options.equality))
    throw new TypeError("Invalid equality semantics.");
  if (options.strings !== void 0 && !["code-unit", "locale"].includes(options.strings))
    throw new TypeError("Invalid string semantics.");
  if (options.strings !== "locale" && (options.locale !== void 0 || options.collatorOptions !== void 0))
    throw new TypeError("Locale options require strings: locale.");
  const collator = options.strings === "locale" ? new Intl.Collator(options.locale, options.collatorOptions) : void 0;
  const equality = options.equality ?? "value";
  const comparisonId = `dataview-order-v2:${collator ? JSON.stringify(collator.resolvedOptions()) : "code-unit"}`;
  function equal(a, b) {
    if (a === b || typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b))
      return true;
    if (equality === "identity")
      return false;
    if (a instanceof Date && b instanceof Date)
      return Object.is(a.getTime(), b.getTime());
    if (Array.isArray(a))
      return Array.isArray(b) && a.length === b.length && equalLists(a, b);
    const ab = bytesOf(a), bb = bytesOf(b);
    if (!ab || !bb || ab.length !== bb.length)
      return false;
    for (let i = 0; i < ab.length; i++)
      if (ab[i] !== bb[i])
        return false;
    return true;
  }
  function compare2(a, b) {
    if (a === b || Object.is(a, b))
      return 0;
    if (typeof a === "number" && typeof b === "number")
      return Number.isNaN(a) ? 1 : Number.isNaN(b) ? -1 : a < b ? -1 : 1;
    if (typeof a === "string" && typeof b === "string")
      return collator ? collator.compare(a, b) : a < b ? -1 : 1;
    if (typeof a === "bigint" && typeof b === "bigint")
      return a < b ? -1 : 1;
    const ar = rank(a), br = rank(b);
    if (ar !== br)
      return ar - br;
    if (ar >= 7)
      return 0;
    if (ar === 6)
      return compareLists(a, b);
    if (a instanceof Date && b instanceof Date)
      return a.getTime() < b.getTime() ? -1 : a.getTime() > b.getTime() ? 1 : 0;
    const ab = bytesOf(a), bb = bytesOf(b);
    if (ab && bb) {
      for (let i = 0; i < Math.min(ab.length, bb.length); i++)
        if (ab[i] !== bb[i])
          return ab[i] - bb[i];
      return ab.length - bb.length;
    }
    return a < b ? -1 : 1;
  }
  function equalLists(a, b) {
    enter(a, b);
    try {
      for (let i = 0; i < a.length; i++)
        if (!equal(a[i], b[i]))
          return false;
      return true;
    } finally {
      open.length -= 2;
    }
  }
  function compareLists(a, b) {
    enter(a, b);
    try {
      for (let i = 0, n = Math.min(a.length, b.length); i < n; i++) {
        const c = compare2(a[i], b[i]);
        if (c)
          return c;
      }
      return Math.sign(a.length - b.length);
    } finally {
      open.length -= 2;
    }
  }
  return { equal, compare: compare2, comparisonId, equality };
}
var compareValues = createValueOperations().compare;
function snapshot(value, byValue, seen = []) {
  if (!byValue || typeof value !== "object" || value === null)
    return value;
  if (value instanceof Date)
    return new Date(value.getTime());
  const bytes = bytesOf(value);
  if (bytes)
    return bytes.slice();
  if (!Array.isArray(value))
    return value;
  if (seen.includes(value))
    throw new TypeError(CYCLE);
  seen.push(value);
  const copy = value.map((v) => snapshot(v, true, seen));
  seen.pop();
  return copy;
}
var operators = ["eq", "neq", "gt", "gte", "lt", "lte", "in", "contains", "startsWith", "endsWith"];
var array = (value, name) => {
  if (!Array.isArray(value))
    throw new TypeError(`Dataview ${name} must be an array.`);
  return value;
};
function normalizeMeta(meta = {}) {
  return {
    selectedRowIds: uniqueIds(Array.isArray(meta.selectedRowIds) ? meta.selectedRowIds : []),
    lockedColumns: Array.isArray(meta.lockedColumns) ? [...new Set(meta.lockedColumns.filter((column) => typeof column === "string" && column.length > 0))] : []
  };
}
function createDataview(request = {}) {
  if (typeof request !== "object" || request === null || Array.isArray(request))
    throw new TypeError("Dataview request must be an object.");
  const filters = (request.filters === void 0 ? [] : array(request.filters, "filters")).map((filter) => {
    fieldParts(filter?.field);
    if (!operators.includes(filter.op))
      throw new TypeError(`Dataview filter op '${String(filter.op)}' is not supported.`);
    return { field: filter.field, op: filter.op, value: filter.value };
  });
  const sorters = (request.sorters === void 0 ? [] : array(request.sorters, "sorters")).map((sorter) => {
    fieldParts(sorter?.field);
    const raw = sorter.direction ?? sorter.dir ?? "asc";
    if (typeof raw !== "string" || !["asc", "desc"].includes(raw.toLowerCase()))
      throw new TypeError(`Dataview sorter direction '${String(raw)}' is not supported.`);
    return { field: sorter.field, direction: raw.toLowerCase() };
  });
  const page = request.page ?? 0, pageSize = request.pageSize;
  if (!Number.isSafeInteger(page) || page < 0)
    throw new RangeError("Dataview page must be a safe integer >= 0.");
  if (pageSize != null && (!Number.isSafeInteger(pageSize) || pageSize <= 0))
    throw new RangeError("Dataview pageSize must be a safe integer > 0.");
  if (pageSize != null && !Number.isSafeInteger(page * pageSize))
    throw new RangeError("Dataview page offset exceeds the safe integer range.");
  let tree;
  if (request.tree !== void 0) {
    const input2 = request.tree;
    if (typeof input2 !== "object" || input2 === null)
      throw new TypeError("Dataview tree must be an object.");
    fieldParts(input2.idField);
    fieldParts(input2.parentIdField);
    if (input2.maxDepth != null && (!Number.isSafeInteger(input2.maxDepth) || input2.maxDepth < 0))
      throw new RangeError("Dataview tree maxDepth must be a safe integer >= 0.");
    for (const flag of ["includeAncestors", "includeDescendantsOfMatch", "expandAll"]) {
      if (input2[flag] !== void 0 && typeof input2[flag] !== "boolean")
        throw new TypeError(`Dataview tree ${flag} must be boolean.`);
    }
    tree = {
      idField: input2.idField,
      parentIdField: input2.parentIdField,
      expandedIds: uniqueIds(input2.expandedIds === void 0 ? [] : array(input2.expandedIds, "expandedIds")),
      expandAll: input2.expandAll ?? input2.expandedIds === void 0,
      collapsedIds: uniqueIds(input2.collapsedIds === void 0 ? [] : array(input2.collapsedIds, "collapsedIds")),
      maxDepth: input2.maxDepth,
      includeAncestors: input2.includeAncestors ?? true,
      includeDescendantsOfMatch: input2.includeDescendantsOfMatch ?? false
    };
  }
  const idField = request.idField ?? tree?.idField ?? "id";
  fieldParts(idField);
  return { filters, sorters, page, pageSize, idField, meta: normalizeMeta(request.meta), tree, semantics: request.semantics === void 0 ? void 0 : normalizeSemantics(request.semantics) };
}
var operand = snapshot;
function compileQuery(request = {}) {
  const view = createDataview({ filters: request.filters, sorters: request.sorters });
  const ops = createValueOperations(request.semantics);
  const captured = view.filters;
  const filters = view.filters.map((filter) => {
    const get = compileAccessor(filter.field), op = filter.op;
    const value = operand(filter.value, ops.equality === "value");
    const members = op === "in" && Array.isArray(value) ? value.map((v) => operand(v, ops.equality === "value")) : void 0;
    filter.value = value;
    if (op === "in")
      filter.members = members;
    const set2 = members && members.length > 16 && members.every((v) => v === null || typeof v !== "object") ? new Set(members) : void 0;
    const primitive = value === null || typeof value !== "object";
    const equal = primitive ? (cell) => cell === value || typeof value === "number" && Number.isNaN(value) && typeof cell === "number" && Number.isNaN(cell) : (cell) => ops.equal(cell, value);
    const valid2 = primitive ? !invalidValue(value) : void 0;
    const range = (cell) => {
      if (!(valid2 ?? !invalidValue(value)) || invalidValue(cell))
        return;
      return ops.compare(cell, value);
    };
    switch (op) {
      case "eq":
        return (row) => equal(get(row));
      case "neq":
        return (row) => !equal(get(row));
      case "gt":
        return (row) => {
          const c = range(get(row));
          return c !== void 0 && c > 0;
        };
      case "gte":
        return (row) => {
          const c = range(get(row));
          return c !== void 0 && c >= 0;
        };
      case "lt":
        return (row) => {
          const c = range(get(row));
          return c !== void 0 && c < 0;
        };
      case "lte":
        return (row) => {
          const c = range(get(row));
          return c !== void 0 && c <= 0;
        };
      case "in":
        return (row) => {
          const cell = get(row);
          return set2 ? set2.has(cell) : members?.some((v) => ops.equal(cell, v)) ?? false;
        };
      case "contains":
        return (row) => {
          const cell = get(row);
          return typeof cell === "string" && typeof value === "string" ? cell.includes(value) : Array.isArray(cell) && cell.some((v) => ops.equal(v, value));
        };
      case "startsWith":
        return (row) => {
          const cell = get(row);
          return typeof cell === "string" && typeof value === "string" && cell.startsWith(value);
        };
      case "endsWith":
        return (row) => {
          const cell = get(row);
          return typeof cell === "string" && typeof value === "string" && cell.endsWith(value);
        };
    }
  });
  const sorters = view.sorters.map((s) => ({ get: compileAccessor(s.field), sign: s.direction === "desc" ? -1 : 1 }));
  const [f0, f1, f2, f3] = filters;
  const matches = filters.length === 1 ? f0 : filters.length === 2 ? (row) => f0(row) && f1(row) : filters.length === 3 ? (row) => f0(row) && f1(row) && f2(row) : filters.length === 4 ? (row) => f0(row) && f1(row) && f2(row) && f3(row) : (row) => {
    for (const f of filters)
      if (!f(row))
        return false;
    return true;
  };
  const comparisons = sorters.length >= 2 && sorters.length <= 4 ? sorters.map((s) => (left, right) => {
    const result = ops.compare(s.get(left), s.get(right));
    return result ? result * s.sign : 0;
  }) : [];
  const [c0, c1, c2, c3] = comparisons;
  const compare2 = sorters.length === 1 ? (a, b) => {
    const result = ops.compare(sorters[0].get(a), sorters[0].get(b));
    return result ? result * sorters[0].sign : 0;
  } : comparisons.length === 2 ? (a, b) => c0(a, b) || c1(a, b) : comparisons.length === 3 ? (a, b) => c0(a, b) || c1(a, b) || c2(a, b) : comparisons.length === 4 ? (a, b) => c0(a, b) || c1(a, b) || c2(a, b) || c3(a, b) : (a, b) => {
    for (const s of sorters) {
      const result = ops.compare(s.get(a), s.get(b));
      if (result)
        return result * s.sign;
    }
    return 0;
  };
  const compiled = Object.freeze({
    ordering: Object.freeze({ comparisonId: ops.comparisonId, sorters: Object.freeze(view.sorters.map((s) => Object.freeze({ field: s.field, direction: s.direction }))) }),
    hasFilters: filters.length > 0,
    matches,
    compare: compare2
  });
  registerQueryDetails(compiled, { compareValues: ops.compare, filters: captured });
  return compiled;
}
var TopK = class {
  constructor(capacity, compare2) {
    this.capacity = capacity;
    this.compare = compare2;
  }
  capacity;
  compare;
  items = [];
  addAccepted(value) {
    if (this.capacity === Infinity) {
      this.items.push(value);
      return;
    }
    if (this.items.length < this.capacity) {
      let index2 = this.items.length;
      this.items.push(value);
      while (index2 > 0) {
        const parent = Math.floor((index2 - 1) / 2);
        if (this.compare(this.items[parent], value) >= 0)
          break;
        this.items[index2] = this.items[parent];
        index2 = parent;
      }
      this.items[index2] = value;
      return;
    }
    const evicted = this.items[0];
    let index = 0;
    while (index * 2 + 1 < this.items.length) {
      let child = index * 2 + 1;
      if (child + 1 < this.items.length && this.compare(this.items[child + 1], this.items[child]) > 0)
        child++;
      if (this.compare(value, this.items[child]) >= 0)
        break;
      this.items[index] = this.items[child];
      index = child;
    }
    this.items[index] = value;
    return evicted;
  }
};
function evaluateTree(rows, view) {
  const tree = view.tree;
  const getId = compileAccessor(tree.idField), getParent = compileAccessor(tree.parentIdField);
  const ids = rows.map((row) => getId(row));
  const keys2 = ids.map((id) => typeof id === "number" && Number.isFinite(id) ? void 0 : rowIdKey(id));
  const keyAt = (index) => keys2[index] ?? (typeof ids[index] === "number" ? JSON.stringify(ids[index]) : void 0);
  const parents = rows.map((row) => getParent(row));
  const byId = /* @__PURE__ */ new Map(), byNumber = /* @__PURE__ */ new Map();
  for (let index = rows.length - 1; index >= 0; index--) {
    const id = ids[index];
    if (typeof id === "number")
      byNumber.set(id, index);
    else {
      const key = keys2[index];
      if (key !== void 0)
        byId.set(key, index);
    }
  }
  const parentIndex = new Int32Array(rows.length);
  for (let index = 0; index < rows.length; index++) {
    const value = parents[index];
    let parent = -1;
    if (typeof value === "number" && Number.isFinite(value))
      parent = byNumber.get(value) ?? -1;
    else {
      const key = rowIdKey(value);
      if (key !== void 0)
        parent = byId.get(key) ?? -1;
    }
    parentIndex[index] = parent === index ? -1 : parent;
  }
  const color = new Uint8Array(rows.length);
  for (let start = 0; start < rows.length; start++) {
    if (color[start] !== 0)
      continue;
    const trail = [];
    let current2 = start;
    while (current2 !== -1 && color[current2] === 0) {
      color[current2] = 1;
      trail.push(current2);
      current2 = parentIndex[current2];
    }
    if (current2 !== -1 && color[current2] === 1) {
      let root = current2;
      for (let node = parentIndex[current2]; node !== current2; node = parentIndex[node])
        root = Math.min(root, node);
      parentIndex[root] = -1;
    }
    for (const node of trail)
      color[node] = 2;
  }
  const children = rows.map(() => {
    return;
  });
  const roots = [];
  for (let index = 0; index < rows.length; index++) {
    const parent = parentIndex[index];
    if (parent === -1)
      roots.push(index);
    else
      (children[parent] ??= []).push(index);
  }
  const query = compileQuery(view);
  if (view.sorters.length) {
    const compare2 = (left, right) => query.compare(rows[left], rows[right]) || left - right;
    roots.sort(compare2);
    for (const group of children)
      if (group && group.length > 1)
        group.sort(compare2);
  }
  const matched = new Uint8Array(rows.length);
  let matchedRows = 0;
  for (let index = 0; index < rows.length; index++) {
    if (query.matches(rows[index])) {
      matched[index] = 1;
      matchedRows++;
    }
  }
  const included = matched.slice();
  if (tree.includeAncestors) {
    const done = new Uint8Array(rows.length);
    for (let index = 0; index < rows.length; index++) {
      if (!matched[index])
        continue;
      for (let parent = parentIndex[index]; parent !== -1 && !done[parent]; parent = parentIndex[parent]) {
        done[parent] = 1;
        included[parent] = 1;
      }
    }
  }
  if (tree.includeDescendantsOfMatch) {
    const done = new Uint8Array(rows.length);
    const stack = [];
    for (let index = 0; index < rows.length; index++) {
      if (!matched[index] || done[index])
        continue;
      stack.push(index);
      while (stack.length) {
        const node = stack.pop();
        if (done[node])
          continue;
        done[node] = 1;
        included[node] = 1;
        for (const child of children[node] ?? [])
          stack.push(child);
      }
    }
  }
  const expanded = new Set(tree.expandedIds.map(idKey));
  const collapsed = new Set((tree.collapsedIds ?? []).map(idKey));
  const all = tree.expandAll ?? tree.expandedIds.length === 0;
  const selected = new Set(view.meta.selectedRowIds.map(idKey));
  const getSelectionId = compileAccessor(view.idField);
  const offset = view.pageSize ? view.page * view.pageSize : 0;
  const end = view.pageSize ? offset + view.pageSize : Infinity;
  const entries2 = [];
  let visibleRows = 0;
  const stackIndex = new Int32Array(rows.length), stackDepth = new Int32Array(rows.length);
  let top = 0;
  for (let index = roots.length - 1; index >= 0; index--) {
    stackIndex[top] = roots[index];
    stackDepth[top++] = 0;
  }
  const anyCollapsed = collapsed.size > 0;
  while (top) {
    const index = stackIndex[--top], depth = stackDepth[top];
    const group = children[index];
    const hasChildren = !!group?.length;
    let isOpen = all;
    if (!all || anyCollapsed) {
      const key = keyAt(index);
      isOpen = all ? key === void 0 || !collapsed.has(key) : key !== void 0 && expanded.has(key);
    }
    const canDescend = isOpen && (tree.maxDepth === void 0 || depth < tree.maxDepth);
    if (included[index]) {
      if (visibleRows >= offset && visibleRows < end) {
        const selectedKey = selected.size ? selectionKey(getSelectionId(rows[index])) : void 0;
        entries2.push({ row: rows[index], meta: {
          depth,
          hasChildren,
          isExpanded: hasChildren && canDescend,
          isMatch: matched[index] === 1,
          isSelected: selectedKey !== void 0 && selected.has(selectedKey),
          parentId: parents[index] ?? null
        } });
      }
      visibleRows++;
    }
    if (canDescend && group)
      for (let child = group.length - 1; child >= 0; child--) {
        stackIndex[top] = group[child];
        stackDepth[top++] = depth + 1;
      }
  }
  return { entries: entries2, matchedRows, visibleRows };
}
function flatPage(rows, query, end) {
  const sample = [];
  let next = 0, reverse = true, strict = false;
  while (next < rows.length && sample.length < 32) {
    const row = rows[next++];
    if (!query.matches(row))
      continue;
    if (sample.length) {
      const c = query.compare(sample[sample.length - 1], row);
      reverse &&= c >= 0;
      strict ||= c > 0;
    }
    sample.push(row);
  }
  if (reverse && strict) {
    for (; next < rows.length; next++)
      if (query.matches(rows[next]))
        sample.push(rows[next]);
    const total2 = sample.length;
    sample.sort(query.compare);
    return { rows: sample.slice(0, end), total: total2 };
  }
  const compare2 = (a, b) => query.compare(a.row, b.row) || a.ordinal - b.ordinal;
  const heap = new TopK(end, compare2);
  let total = 0;
  const add = (row) => {
    const ordinal = total++;
    if (heap.items.length < end)
      heap.addAccepted({ row, ordinal });
    else if (query.compare(row, heap.items[0].row) < 0) {
      const candidate = heap.items[0];
      candidate.row = row;
      candidate.ordinal = ordinal;
      heap.addAccepted(candidate);
    }
  };
  for (const row of sample)
    add(row);
  for (; next < rows.length; next++)
    if (query.matches(rows[next]))
      add(rows[next]);
  heap.items.sort(compare2);
  return { rows: heap.items.map((c) => c.row), total };
}
function evaluateFlat(rows, view) {
  const query = compileQuery(view);
  const selected = new Set(view.meta.selectedRowIds.map(idKey));
  const getId = compileAccessor(view.idField);
  const offset = view.pageSize ? view.page * view.pageSize : 0;
  const end = view.pageSize ? offset + view.pageSize : Infinity;
  const entries2 = [];
  let matchedRows = 0;
  function append(row) {
    if (matchedRows >= offset && matchedRows < end) {
      const key = selected.size ? selectionKey(getId(row)) : void 0;
      entries2.push({ row, meta: {
        depth: 0,
        hasChildren: false,
        isExpanded: false,
        isMatch: true,
        isSelected: key !== void 0 && selected.has(key),
        parentId: null
      } });
    }
    matchedRows++;
  }
  if (view.sorters.length && rows.length >= 1024 && end <= rows.length / 16) {
    const result = flatPage(rows, query, end);
    matchedRows = offset;
    for (let i = offset; i < result.rows.length; i++)
      append(result.rows[i]);
    matchedRows = result.total;
  } else if (view.sorters.length || !view.filters.length) {
    const ordered = view.filters.length ? rows.filter(query.matches) : view.sorters.length ? [...rows] : rows;
    if (view.sorters.length)
      ordered.sort(query.compare);
    matchedRows = offset;
    for (let index = offset; index < Math.min(end, ordered.length); index++)
      append(ordered[index]);
    matchedRows = ordered.length;
  } else {
    for (const row of rows)
      if (query.matches(row))
        append(row);
  }
  return { entries: entries2, matchedRows, visibleRows: matchedRows };
}
function evaluateDataview(rows, view) {
  const result = view.tree ? evaluateTree(rows, view) : evaluateFlat(rows, view);
  const pageCount = view.pageSize ? Math.ceil(result.visibleRows / view.pageSize) : Number(result.visibleRows > 0);
  return {
    ...result,
    totalRows: rows.length,
    page: view.page,
    pageSize: view.pageSize,
    pageCount,
    hasPreviousPage: !!view.pageSize && view.page > 0 && pageCount > 0,
    hasNextPage: !!view.pageSize && view.page < pageCount - 1
  };
}
function updateRows(rows, ids, updates, idField = "id") {
  if (ids.length !== updates.length)
    throw new Error("updateRows expects ids and updates arrays with equal length.");
  const getId = compileAccessor(idField);
  if (!ids.length)
    return rows;
  const patches = /* @__PURE__ */ new Map();
  for (let index = 0; index < ids.length; index++) {
    const patch = updates[index];
    if (patch === null || typeof patch !== "object" || Array.isArray(patch))
      throw new TypeError("Row patches must be objects.");
    patches.set(idKey(ids[index]), patch);
  }
  let next;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index], value = getId(row);
    if (value === void 0)
      continue;
    const patch = patches.get(idKey(value));
    if (!patch)
      continue;
    const keys2 = Reflect.ownKeys(patch).filter((key) => Object.prototype.propertyIsEnumerable.call(patch, key));
    if (!keys2.some((key) => !Object.hasOwn(row, key) || !Object.is(Reflect.get(row, key), Reflect.get(patch, key))))
      continue;
    next ??= rows.slice();
    next[index] = { ...row, ...patch };
  }
  return next ?? rows;
}
function addRows(rows, newRows, anchorId, position = "after", idField = "id") {
  const getId = compileAccessor(idField);
  if (position !== "before" && position !== "after")
    throw new TypeError("Row insertion position must be before or after.");
  if (!newRows.length)
    return rows;
  if (!rows.length || anchorId === void 0)
    return [...rows, ...newRows];
  const key = idKey(anchorId);
  const anchor = rows.findIndex((row) => {
    const id = getId(row);
    return id !== void 0 && idKey(id) === key;
  });
  const index = anchor < 0 ? rows.length : anchor + Number(position === "after");
  return [...rows.slice(0, index), ...newRows, ...rows.slice(index)];
}
function removeRows(rows, ids, idField = "id") {
  const getId = compileAccessor(idField);
  if (!ids.length)
    return rows;
  const keys2 = new Set(ids.map(idKey));
  const result = rows.filter((row) => {
    const value = getId(row);
    return value === void 0 || !keys2.has(idKey(value));
  });
  return result.length === rows.length ? rows : result;
}
function setParent(rows, nodeId, parentId, idField = "id", parentIdField = "parentId") {
  const getId = compileAccessor(idField), getParent = compileAccessor(parentIdField);
  const node = idKey(nodeId), parent = rowIdKey(parentId);
  if (!rows.length)
    return rows;
  const byId = /* @__PURE__ */ new Map();
  const targets = [];
  for (let index = 0; index < rows.length; index++) {
    const key = rowIdKey(getId(rows[index]));
    if (key !== void 0 && !byId.has(key))
      byId.set(key, rows[index]);
    if (key === node)
      targets.push(index);
  }
  if (!targets.length)
    return rows;
  const seen = /* @__PURE__ */ new Set();
  for (let key = parent; key !== void 0; ) {
    if (key === node || seen.has(key))
      throw new Error("setParent would create or attach to a parent cycle.");
    seen.add(key);
    const ancestor = byId.get(key);
    key = ancestor ? rowIdKey(getParent(ancestor)) : void 0;
  }
  let next;
  for (const index of targets) {
    if (rowIdKey(getParent(rows[index])) === parent)
      continue;
    next ??= rows.slice();
    next[index] = setField(rows[index], parentIdField, parentId);
  }
  return next ?? rows;
}
var lower = (v) => (v == null ? "" : String(v)).toLowerCase();
function predicate(filter) {
  const { field, op, value } = filter;
  if (op === "in") {
    const set2 = new Set((Array.isArray(value) ? value : [value]).map((v) => typeof v === "string" ? v.toLowerCase() : v));
    return (row) => {
      const v = row[field];
      return set2.has(typeof v === "string" ? v.toLowerCase() : v);
    };
  }
  if (typeof value === "string" && op !== "gt" && op !== "gte" && op !== "lt" && op !== "lte") {
    const needle = value.toLowerCase();
    switch (op) {
      case "contains":
        return (row) => lower(row[field]).includes(needle);
      case "startsWith":
        return (row) => lower(row[field]).startsWith(needle);
      case "endsWith":
        return (row) => lower(row[field]).endsWith(needle);
      case "neq":
        return (row) => lower(row[field]) !== needle;
      default:
        return (row) => lower(row[field]) === needle;
    }
  }
  return (row) => {
    const v = row[field];
    switch (op) {
      case "gt":
        return v != null && v > value;
      case "gte":
        return v != null && v >= value;
      case "lt":
        return v != null && v < value;
      case "lte":
        return v != null && v <= value;
      case "neq":
        return v !== value;
      default:
        return v === value;
    }
  };
}
function dataSource(rows, options = {}) {
  const idField = options.tree?.idField ?? options.idField ?? "id";
  let current2 = rows;
  let cacheKey = "";
  let cache = null;
  let matchKey = "";
  let matchIds = null;
  let matchRows = [];
  let branches = null;
  let aggKey = "";
  let aggCache = null;
  const matching = (filters) => {
    const key = JSON.stringify(filters);
    if (matchIds && key === matchKey)
      return matchIds;
    const tests = filters.map(predicate);
    const ids = [];
    const hits = [];
    for (const row of current2)
      if (tests.every((t) => t(row))) {
        ids.push(row[idField]);
        hits.push(row);
      }
    matchKey = key;
    matchIds = ids;
    matchRows = hits;
    return ids;
  };
  const activeFilters = (q = {}) => (q.filters ?? []).filter((f) => f && f.field && f.value !== "" && f.value != null);
  return {
    get rows() {
      return current2;
    },
    idField,
    tree: options.tree,
    query(q = {}) {
      const key = JSON.stringify([q.filters ?? [], q.sorters ?? [], q.expanded ?? [], q.collapsed ?? []]);
      if (cache && key === cacheKey)
        return cache;
      const filters = activeFilters(q);
      const filtering = filters.length > 0;
      const view = createDataview({
        idField,
        semantics: { strings: "locale" },
        sorters: q.sorters ?? [],
        filters: filtering ? [{ field: idField, op: "in", value: matching(filters) }] : [],
        tree: options.tree ? {
          ...options.tree,
          includeAncestors: true,
          ...filtering ? { expandAll: true, collapsedIds: q.collapsed ?? [] } : { expandedIds: q.expanded ?? [] }
        } : void 0
      });
      const result = evaluateDataview(current2, view);
      cache = {
        entries: result.entries,
        totalRows: result.totalRows,
        matchedRows: result.matchedRows,
        visibleRows: result.visibleRows
      };
      cacheKey = key;
      return cache;
    },
    setRows(next) {
      current2 = next;
      cache = null;
      cacheKey = "";
      matchIds = null;
      matchRows = [];
      branches = null;
      aggCache = null;
      aggKey = "";
    },
    branchIds() {
      if (!options.tree)
        return [];
      if (branches)
        return branches;
      const parents = /* @__PURE__ */ new Set();
      for (const row of current2) {
        const parent = row[options.tree.parentIdField];
        if (parent != null)
          parents.add(parent);
      }
      branches = current2.filter((row) => parents.has(row[idField])).map((row) => row[idField]);
      return branches;
    },
    aggregate(q, spec) {
      const filters = activeFilters(q);
      const key = JSON.stringify([filters, spec]);
      if (aggCache && key === aggKey)
        return aggCache;
      let rows2 = current2;
      if (filters.length) {
        matching(filters);
        rows2 = matchRows;
      }
      aggCache = { rows: aggregate(rows2, spec), matchedRows: rows2.length, totalRows: current2.length };
      aggKey = key;
      return aggCache;
    }
  };
}
var UNIT_MS = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5 };
function valueAt(row, path) {
  if (!path.includes("."))
    return Object.hasOwn(row, path) ? row[path] : void 0;
  let v = row;
  for (const part of path.split(".")) {
    if (v == null || typeof v !== "object" || !Object.hasOwn(v, part))
      return;
    v = v[part];
  }
  return v;
}
function timeOf(v) {
  if (typeof v === "number")
    return v;
  if (v instanceof Date)
    return v.getTime();
  if (typeof v === "string" && v)
    return Date.parse(v);
  return Number.NaN;
}
function unitStart(ms, unit) {
  const fixed2 = UNIT_MS[unit];
  if (unit === "week")
    return Math.floor((ms - 4 * 864e5) / fixed2) * fixed2 + 4 * 864e5;
  if (fixed2)
    return Math.floor(ms / fixed2) * fixed2;
  const d = new Date(ms);
  return unit === "month" ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) : Date.UTC(d.getUTCFullYear(), 0, 1);
}
function unitNext(ms, unit) {
  const fixed2 = UNIT_MS[unit];
  if (fixed2)
    return ms + fixed2;
  const d = new Date(ms);
  return unit === "month" ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) : Date.UTC(d.getUTCFullYear() + 1, 0, 1);
}
function keyFn(group) {
  const { field, bucket } = group;
  if (bucket === void 0)
    return (row) => valueAt(row, field) ?? null;
  if (typeof bucket === "number") {
    if (!(bucket > 0))
      throw new RangeError("aggregate: a numeric bucket must be a positive width");
    return (row) => {
      const v = valueAt(row, field);
      return typeof v === "number" && Number.isFinite(v) ? Math.floor(v / bucket) * bucket : null;
    };
  }
  if (!["minute", "hour", "day", "week", "month", "year"].includes(bucket))
    throw new RangeError(`aggregate: unknown time bucket "${bucket}"`);
  return (row) => {
    const t = timeOf(valueAt(row, field));
    return Number.isFinite(t) ? unitStart(t, bucket) : null;
  };
}
var compare = (a, b) => {
  if (a === b)
    return 0;
  if (a == null)
    return 1;
  if (b == null)
    return -1;
  if (typeof a === "number" && typeof b === "number")
    return a - b;
  return String(a).localeCompare(String(b));
};
function aggregate(rows, spec = {}) {
  const groups = (spec.groupBy === void 0 ? [] : Array.isArray(spec.groupBy) ? spec.groupBy : [spec.groupBy]).map((g) => typeof g === "string" ? { field: g } : g);
  const measures = spec.measures?.length ? spec.measures : [{ op: "count" }];
  for (const m of measures)
    if (m.op !== "count" && !m.field)
      throw new TypeError(`aggregate: the measure "${m.op}" needs a field`);
  const keyNames = groups.map((g) => g.as ?? g.field);
  const measureNames = measures.map((m) => m.as ?? (m.op === "count" ? "count" : m.op + "_" + m.field));
  const keys2 = groups.map(keyFn);
  const fresh = (k) => ({
    keys: k,
    count: 0,
    m: measures.map((m) => m.op === "distinct" ? /* @__PURE__ */ new Set() : [0, 0, Infinity, -Infinity])
  });
  const add = (acc, row) => {
    acc.count++;
    for (let j = 0; j < measures.length; j++) {
      const m = measures[j];
      if (m.op === "count")
        continue;
      const v = valueAt(row, m.field);
      const slot = acc.m[j];
      if (slot instanceof Set) {
        if (v != null)
          slot.add(v);
        continue;
      }
      if (typeof v !== "number" || !Number.isFinite(v))
        continue;
      slot[0] += v;
      slot[1]++;
      if (v < slot[2])
        slot[2] = v;
      if (v > slot[3])
        slot[3] = v;
    }
  };
  const map = /* @__PURE__ */ new Map();
  const single = keys2.length === 1 ? keys2[0] : null;
  for (const row of rows) {
    let acc;
    if (single) {
      const k = single(row);
      acc = map.get(k);
      if (!acc)
        map.set(k, acc = fresh([k]));
    } else {
      const ks = keys2.map((f) => f(row));
      const id = keys2.length ? JSON.stringify(ks) : "";
      acc = map.get(id);
      if (!acc)
        map.set(id, acc = fresh(ks));
    }
    add(acc, row);
  }
  const g0 = groups[0];
  if (spec.fill && groups.length === 1 && g0.bucket !== void 0 && map.size > 1) {
    const present = [...map.keys()].filter((k) => typeof k === "number");
    if (present.length) {
      const lo = Math.min(...present), hi = Math.max(...present);
      const step = (k) => typeof g0.bucket === "number" ? k + g0.bucket : unitNext(k, g0.bucket);
      let n = 0;
      for (let k = lo; k <= hi && n < 1e4; k = step(k), n++)
        if (!map.has(k))
          map.set(k, fresh([k]));
    }
  }
  let list = [...map.values()];
  const value = (acc, j) => {
    const m = measures[j];
    if (m.op === "count")
      return acc.count;
    const slot = acc.m[j];
    if (slot instanceof Set)
      return slot.size;
    if (m.op === "sum")
      return slot[0];
    if (!slot[1])
      return null;
    return m.op === "avg" ? slot[0] / slot[1] : m.op === "min" ? slot[2] : slot[3];
  };
  const sortBy = spec.sort?.by ?? (spec.limit !== void 0 ? measureNames[0] : keyNames[0]);
  const dir = spec.sort?.direction ?? (spec.sort || spec.limit === void 0 ? "asc" : "desc");
  if (sortBy !== void 0) {
    const ki = keyNames.indexOf(sortBy), mi = measureNames.indexOf(sortBy);
    if (ki < 0 && mi < 0)
      throw new RangeError(`aggregate: cannot sort by "${sortBy}" - not a key or a measure`);
    const pick = (a) => ki >= 0 ? a.keys[ki] : value(a, mi);
    list.sort((a, b) => (dir === "desc" ? -1 : 1) * compare(pick(a), pick(b)));
  }
  if (spec.limit !== void 0 && list.length > spec.limit) {
    const rest = list.slice(spec.limit);
    list = list.slice(0, Math.max(0, spec.limit));
    if (spec.other !== void 0) {
      const other = fresh(keyNames.map((_, i) => i === 0 ? spec.other : null));
      for (const acc of rest) {
        other.count += acc.count;
        acc.m.forEach((slot, j) => {
          const into = other.m[j];
          if (slot instanceof Set)
            for (const v of slot)
              into.add(v);
          else {
            const t = into;
            t[0] += slot[0];
            t[1] += slot[1];
            t[2] = Math.min(t[2], slot[2]);
            t[3] = Math.max(t[3], slot[3]);
          }
        });
      }
      list.push(other);
    }
  }
  return list.map((acc) => {
    const out = {};
    keyNames.forEach((name, i) => out[name] = acc.keys[i]);
    measureNames.forEach((name, j) => out[name] = value(acc, j));
    return out;
  });
}
function parseFilter(field, text2, kind = "text") {
  const raw = text2.trim();
  if (!raw)
    return null;
  if (kind === "select")
    return { field, op: "eq", value: raw };
  if (kind === "number") {
    const m = /^(>=|<=|!=|>|<|=)?\s*(-?\d+(?:\.\d+)?)$/.exec(raw);
    if (!m)
      return null;
    const ops = {
      ">=": "gte",
      "<=": "lte",
      "!=": "neq",
      ">": "gt",
      "<": "lt",
      "=": "eq"
    };
    return { field, op: ops[m[1] ?? "="] ?? "eq", value: Number(m[2]) };
  }
  return { field, op: "contains", value: raw };
}
function filterText(filter) {
  if (!filter)
    return "";
  const sym = { gte: ">=", lte: "<=", neq: "!=", gt: ">", lt: "<" };
  return (sym[filter.op] ?? "") + String(filter.value ?? "");
}
function cycleSort(sorters = [], field, add = false) {
  const at = sorters.findIndex((s) => s.field === field);
  const dir = at < 0 ? void 0 : sorters[at].direction ?? sorters[at].dir ?? "asc";
  const next = dir === void 0 ? "asc" : dir === "asc" ? "desc" : null;
  if (!add)
    return next ? [{ field, direction: next }] : [];
  const kept = sorters.map((s) => ({ field: s.field, direction: s.direction ?? s.dir ?? "asc" }));
  if (at < 0)
    return [...kept, { field, direction: "asc" }];
  if (!next)
    return kept.filter((_, i) => i !== at);
  kept[at] = { field, direction: next };
  return kept;
}
var MAX_SIZER_PX = 15e6;
var OVERSCAN = 4;
function sizerHeight(total, rowHeight) {
  return Math.min(total * rowHeight, MAX_SIZER_PX);
}
function realOffset(scrollTop, viewport, total, rowHeight) {
  const real = total * rowHeight - viewport;
  const capped = sizerHeight(total, rowHeight) - viewport;
  if (real <= 0 || capped <= 0)
    return 0;
  return scrollTop / capped * real;
}
function virtualWindow(scrollTop, viewport, rowHeight, total, overscan = OVERSCAN) {
  const visible = Math.ceil(viewport / rowHeight) + overscan * 2;
  const offset = realOffset(scrollTop, viewport, total, rowHeight);
  let first = Math.max(0, Math.floor(offset / rowHeight) - overscan);
  if (first + visible > total)
    first = Math.max(0, total - visible);
  return { first, count: Math.min(visible, total), shift: first * rowHeight - (offset - scrollTop) };
}
function scrollTopFor(index, viewport, rowHeight, total) {
  const real = Math.max(0, Math.min(total - 1, index)) * rowHeight;
  const span = total * rowHeight - viewport;
  return span > 0 ? real * ((sizerHeight(total, rowHeight) - viewport) / span) : 0;
}
function scrollIntoViewTop(index, scrollTop, viewport, rowHeight, total) {
  const top = scrollTopFor(index, viewport, rowHeight, total);
  const shown = realOffset(scrollTop, viewport, total, rowHeight);
  const row = index * rowHeight;
  if (row >= shown && row + rowHeight <= shown + viewport)
    return scrollTop;
  if (row < shown)
    return top;
  return scrollTopFor(index - Math.max(0, Math.floor(viewport / rowHeight) - 1), viewport, rowHeight, total);
}
function sheetUrl(link) {
  return link.sheet?.href ?? link.href;
}
var LINK_ATTR = "data-df-theme-link";
var inflight = /* @__PURE__ */ new Map();
function themeJsonHref(id) {
  const $ = defussQuery();
  const tokens3 = $("#tokens-css").get(0) ?? $('link[href*="default-semantic-tokens.css"]').get(0);
  if (tokens3)
    return new URL(`../${id}.json`, sheetUrl(tokens3)).href;
  return `${id}.json`;
}
function parseThemeLinks(text2) {
  let raw;
  try {
    raw = JSON.parse(text2);
  } catch (e) {
    throw new Error(`theme links: invalid JSON - ${e instanceof Error ? e.message : e}`);
  }
  const file = raw;
  if (!file || file.schema !== "v1")
    throw new Error('theme links: $.schema must be "v1"');
  if (!Array.isArray(file.links))
    throw new Error("theme links: $.links must be an array");
  for (const [i, node] of file.links.entries()) {
    if (!node || node.type !== "link")
      throw new Error(`theme links: $.links[${i}].type must be "link" (got ${JSON.stringify(node && node.type)})`);
    if (!node.attributes || typeof node.attributes !== "object")
      throw new Error(`theme links: $.links[${i}].attributes must be an object`);
  }
  return { schema: "v1", links: file.links };
}
function clearThemeLinks() {
  defussQuery()(`link[${LINK_ATTR}]`).remove();
}
function applyThemeLinks(themeId, links) {
  const $ = defussQuery();
  if (!$("#df-theme-links").get(0)) {
    const marker = document.createElement("template");
    marker.id = "df-theme-links";
    document.head.append(marker);
  }
  clearThemeLinks();
  for (const node of links) {
    const rel = node.attributes.rel ?? "";
    const href = node.attributes.href ?? "";
    const existing2 = $(`link[rel="${CSS.escape(rel)}"][href="${CSS.escape(href)}"]`).get(0);
    if (existing2)
      continue;
    const link = document.createElement("link");
    for (const [name, value] of Object.entries(node.attributes))
      link.setAttribute(name, String(value));
    link.setAttribute(LINK_ATTR, themeId);
    document.head.append(link);
  }
}
function loadTheme(id, href) {
  if (!id || id === "default") {
    clearThemeLinks();
    return Promise.resolve();
  }
  let pending = inflight.get(id);
  if (!pending) {
    pending = (async () => {
      try {
        const res = await fetch(href ?? themeJsonHref(id));
        return res.ok ? parseThemeLinks(await res.text()) : null;
      } catch (e) {
        if (e instanceof SyntaxError || e instanceof Error && e.message.startsWith("theme links"))
          throw e;
        return null;
      }
    })();
    inflight.set(id, pending);
  }
  return pending.then((file) => {
    if (file)
      applyThemeLinks(id, file.links);
    else
      clearThemeLinks();
  });
}
function defussGlobals() {
  const runtime = defussQuery();
  const registry = runtime.shadcn ??= {};
  if (typeof globalThis.$ !== "function")
    globalThis.$ = document.querySelector.bind(document);
  return registry;
}
function safeShowPopover(el2) {
  const show2 = () => {
    try {
      el2.showPopover();
    } catch {
    }
  };
  const displayed = () => getComputedStyle(el2).display !== "none";
  if (!displayed()) {
    show2();
    return;
  }
  const deadline = performance.now() + 500;
  const tick2 = () => {
    if (!displayed() || performance.now() > deadline)
      show2();
    else
      requestAnimationFrame(tick2);
  };
  requestAnimationFrame(tick2);
}
var SHARED_ABI = "0.10.2";
var existing = Reflect.get(globalThis, "df$");
if (existing !== void 0) {
  throw new Error("defuss-shadcn core: globalThis.df$ is already defined - load core OR all, never both and never twice");
}
var df = createDf$(exports_dist);
Reflect.set(globalThis, "df$", df);
var shadcn = df.shadcn ??= {};
shadcn.shared = {
  abi: SHARED_ABI,
  defussGlobals,
  safeShowPopover,
  defussQuery,
  debounce,
  textLocale,
  animateCount,
  clampIndex,
  coerceIndex,
  presentationScope,
  revealAttr,
  entrance,
  draw,
  anim,
  bindGlobalKeys,
  isEditableTarget,
  loadTheme,
  sheetUrl,
  mathClone,
  mathText,
  asEditor,
  builtinEditor,
  editorControl,
  editorKey,
  editorProblem,
  focusEditor,
  valueType,
  carriesRecords,
  dropEffectFor,
  dropEffects,
  droppedRecords,
  endRecordDrag,
  placeRecords,
  recordDrag,
  startRecordDrag,
  subtreeOf,
  topRoots,
  withoutRecords,
  bindMedia,
  mediaApply,
  mediaMarkup,
  mediaOf,
  mediaPaint,
  mediaRead,
  mediaTextTracks,
  mediaTime,
  mediaTracks,
  elementModel,
  renderModel,
  settleTemplates,
  componentState,
  bindComponent,
  unbindComponent,
  createStore,
  computed,
  persisted,
  reload,
  forget,
  persistOk,
  viewPersistence,
  dataSource,
  parseFilter,
  filterText,
  cycleSort,
  aggregate,
  virtualWindow,
  sizerHeight,
  scrollTopFor,
  scrollIntoViewTop
};
Reflect.set(df, "store", { create: createStore, computed, persisted, available: storageAvailable });
Reflect.set(df, "dataview", {
  source: dataSource,
  aggregate,
  parseFilter,
  cycleSort,
  create: createDataview,
  evaluate: evaluateDataview,
  addRows,
  removeRows,
  updateRows,
  setParent
});
Reflect.set(df, "anim", anim);
if (typeof document !== "undefined") {
  const captureAll = () => {
    if (document.body)
      captureAuthored(document.body);
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes)
          if (n.nodeType === Node.ELEMENT_NODE)
            captureAuthored(n);
    }).observe(document, { childList: true, subtree: true });
  };
  if (document.body)
    captureAll();
  else
    document.addEventListener("DOMContentLoaded", captureAll, { once: true });
}
shadcn.anim = anim;
installDdf({
  abi: SHARED_ABI,
  defussGlobals,
  safeShowPopover,
  defussQuery,
  debounce,
  presentation: presentationScope,
  animateCount,
  revealAttr,
  entrance,
  draw,
  anim,
  bindGlobalKeys,
  isEditableTarget,
  loadTheme,
  clampIndex,
  coerceIndex
});

// node_modules/defuss-shadcn/dist/components/knob/knob.js
var __df$core = globalThis.df$;
var __df$shared = __df$core && __df$core.shadcn && __df$core.shadcn.shared;
if (!__df$shared || __df$shared.abi !== "0.10.2") {
  throw new Error(
    "defuss-shadcn: runtime incomplete; load core before component scripts, or load all alone"
  );
}
var { defussGlobals: defussGlobals2, defussQuery: defussQuery2, componentState: componentState2, bindComponent: bindComponent2, textLocale: textLocale2 } = __df$shared;
var df$ = defussGlobals2();
var dfDollar = defussQuery2();
var knobStates = ["default", "adjusting", "disabled"];
var MIN_SPEED = 0.02;
var KEY_STEP = 0.01;
var FINE_STEP = 1e-3;
var PAGE_STEP = 0.1;
var MAX_TICKS = 49;
var THEME_COLORS = /^(chart-[1-5]|primary|destructive|foreground|muted-foreground)$/;
var rings = 0;
var clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
var num2 = (v, fallback) => {
  const n = typeof v === "number" ? v : v === null || v === void 0 || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
var esc2 = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
var tidy = (v) => Number(v.toPrecision(12));
var round4 = (v) => String(Math.round(v * 1e4) / 1e4);
var sameSign = (r) => r.min !== 0 && r.max !== 0 && Math.sign(r.min) === Math.sign(r.max);
var linear = {
  value: (p, r) => r.min + p * (r.max - r.min),
  position: (v, r) => r.max === r.min ? 0 : (v - r.min) / (r.max - r.min)
};
var SCALES = {
  linear,
  // equal ratios per share of the turn - frequency, time: from 20 Hz to 20 kHz every decade turns as far
  exponential: {
    value: (p, r) => sameSign(r) ? r.min * Math.pow(r.max / r.min, p) : linear.value(p, r),
    position: (v, r) => sameSign(r) ? Math.log(v / r.min) / Math.log(r.max / r.min) : linear.position(v, r)
  },
  // the mirror of exponential: fast at the start of the turn, fine at its end
  logarithmic: {
    value: (p, r) => sameSign(r) ? r.min + r.max - r.min * Math.pow(r.max / r.min, 1 - p) : linear.value(p, r),
    position: (v, r) => sameSign(r) ? 1 - Math.log((r.min + r.max - v) / r.min) / Math.log(r.max / r.min) : linear.position(v, r)
  },
  // a curve: exponent 2 (default) is fine at the start, 0.5 fine at the end
  power: {
    value: (p, r) => r.min + (r.max - r.min) * Math.pow(p, r.exponent),
    position: (v, r) => Math.pow(clamp(linear.position(v, r), 0, 1), 1 / r.exponent)
  },
  // a gain in dB on an audio taper - the amplitude grows with the turn to the power of the exponent (3, default): the
  // turn's start is the min (-60 dB), its end the max
  decibel: {
    value: (p, r) => {
      const floor = Math.pow(10, (r.min - r.max) / (20 * r.exponent));
      return r.max + 20 * r.exponent * Math.log10(floor + (1 - floor) * p);
    },
    position: (v, r) => {
      const floor = Math.pow(10, (r.min - r.max) / (20 * r.exponent));
      return (Math.pow(10, (v - r.max) / (20 * r.exponent)) - floor) / (1 - floor);
    }
  }
};
var fixed = (locale, digits) => new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
var three = (locale) => new Intl.NumberFormat(locale, { minimumSignificantDigits: 3, maximumSignificantDigits: 3 });
var autoDecimals = (c) => {
  if (c.step !== null)
    return Math.min(6, (String(c.step).split(".")[1] ?? "").length);
  const span = Math.abs(c.max - c.min);
  return span >= 100 ? 0 : span >= 10 ? 1 : 2;
};
var withUnit = (text2, unit) => unit ? `${text2} ${unit}` : text2;
var SI = [
  [1e9, "G"],
  [1e6, "M"],
  [1e3, "k"],
  [1, ""],
  [1e-3, "m"]
];
var FORMATS = {
  number: (v, c) => withUnit(fixed(c.locale, c.decimals ?? autoDecimals(c)).format(v), c.unit),
  // with a metric prefix and three significant digits: 440 Hz, 1.20 kHz, 500 mHz
  si: (v, c) => {
    const a = Math.abs(v);
    const [f, prefix] = a === 0 ? [1, ""] : SI.find(([x]) => a >= x) ?? SI[SI.length - 1];
    const n = c.decimals === null ? three(c.locale) : fixed(c.locale, c.decimals);
    return withUnit(n.format(v / f), `${prefix}${c.unit}`);
  },
  // a fraction as a percentage: 0.5 is 50 %
  percent: (v, c) => new Intl.NumberFormat(c.locale, {
    style: "percent",
    minimumFractionDigits: c.decimals ?? 0,
    maximumFractionDigits: c.decimals ?? 0
  }).format(v),
  // seconds: below one in milliseconds - 250 ms, 1.20 s
  time: (v, c) => {
    const n = c.decimals === null ? three(c.locale) : fixed(c.locale, c.decimals);
    return Math.abs(v) < 1 ? `${n.format(v * 1e3)} ms` : `${n.format(v)} s`;
  },
  // always with its sign: +12 st, -3.0 dB
  signed: (v, c) => {
    const d = c.decimals ?? autoDecimals(c);
    const text2 = new Intl.NumberFormat(c.locale, {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
      signDisplay: "exceptZero"
    }).format(v);
    return withUnit(text2, c.unit);
  }
};
var runtimeOf = (el2) => el2._knob;
var inputOf = (el2) => dfDollar(el2).find("input.knob-input").get(0);
function rangeOf(el2, input2) {
  const scale = el2.getAttribute("data-scale") ?? "linear";
  const exponent = num2(el2.getAttribute("data-exponent"), scale === "decibel" ? 3 : 2);
  return {
    min: num2(input2.getAttribute("min"), 0),
    max: num2(input2.getAttribute("max"), 100),
    exponent: exponent > 0 ? exponent : 1
  };
}
var scaleOf = (el2) => SCALES[el2.getAttribute("data-scale") ?? "linear"] ?? linear;
function valueAt2(el2, p) {
  const r = rangeOf(el2, runtimeOf(el2).input);
  let v = NaN;
  try {
    v = scaleOf(el2).value(clamp(p, 0, 1), r);
  } catch {
    v = NaN;
  }
  return Number.isFinite(v) ? v : linear.value(clamp(p, 0, 1), r);
}
function positionAt(el2, v) {
  const r = rangeOf(el2, runtimeOf(el2).input);
  let p = NaN;
  try {
    p = scaleOf(el2).position(v, r);
  } catch {
    p = NaN;
  }
  return clamp(Number.isFinite(p) ? p : linear.position(v, r), 0, 1);
}
function settle(el2, v) {
  const input2 = runtimeOf(el2).input;
  const r = rangeOf(el2, input2);
  const lo = Math.min(r.min, r.max);
  const hi = Math.max(r.min, r.max);
  let out = clamp(Number.isFinite(v) ? v : lo, lo, hi);
  const step = Number(input2.getAttribute("step"));
  if (step > 0)
    out = clamp(r.min + Math.round((out - r.min) / step) * step, lo, hi);
  return tidy(out);
}
function textOf(el2, v) {
  const input2 = runtimeOf(el2).input;
  const r = rangeOf(el2, input2);
  const d = Number.parseInt(el2.getAttribute("data-decimals") ?? "", 10);
  const context = {
    unit: el2.getAttribute("data-unit") ?? "",
    decimals: Number.isFinite(d) && d >= 0 ? Math.min(d, 20) : null,
    locale: textLocale2(el2),
    min: r.min,
    max: r.max,
    step: Number(input2.getAttribute("step")) > 0 ? Number(input2.getAttribute("step")) : null
  };
  const format2 = FORMATS[el2.getAttribute("data-format") ?? "number"] ?? FORMATS.number;
  try {
    return String(format2(v, context));
  } catch {
    return FORMATS.number(v, context);
  }
}
function ringsOf(raw) {
  if (!Array.isArray(raw))
    return [];
  const seen = /* @__PURE__ */ new Set();
  return raw.filter((r) => r && typeof r === "object" && r.id != null && !seen.has(String(r.id)) && seen.add(String(r.id))).map((r) => ({
    id: String(r.id),
    label: r.label == null ? String(r.id) : String(r.label),
    amount: clamp(num2(r.amount, 0), -1, 1),
    ...r.color == null ? {} : { color: String(r.color) },
    bipolar: r.bipolar === true
  }));
}
function colorOf(ring, i) {
  const c = ring.color ?? "";
  if (THEME_COLORS.test(c))
    return `var(--${c})`;
  if (c && typeof CSS !== "undefined" && CSS.supports("color", c))
    return c;
  return `var(--chart-${i % 5 + 1})`;
}
function ringsText(list) {
  if (!list.length)
    return "";
  const share = (r) => `${r.bipolar ? "\xB1" : r.amount < 0 ? "-" : "+"} ${Math.round(Math.abs(r.amount) * 100)} %`;
  return `Modulated by ${list.map((r) => `${r.label} (${share(r)})`).join(", ")}`;
}
function ticksOf(el2) {
  const attr = el2.getAttribute("data-ticks");
  if (attr === null)
    return [];
  const count = Number.parseInt(attr, 10);
  if (count >= 2)
    return Array.from({ length: Math.min(count, MAX_TICKS) }, (_, i) => i / (Math.min(count, MAX_TICKS) - 1));
  const input2 = runtimeOf(el2).input;
  const step = Number(input2.getAttribute("step"));
  const r = rangeOf(el2, input2);
  const steps = step > 0 ? Math.floor(Math.abs(r.max - r.min) / step + 1e-9) + 1 : Infinity;
  if (steps > MAX_TICKS)
    return [];
  const dir = Math.sign(r.max - r.min) || 1;
  return Array.from({ length: steps }, (_, i) => positionAt(el2, r.min + i * step * dir));
}
function renderDial(el2) {
  const rt = runtimeOf(el2);
  const n = rt.rings.length;
  const markup = rt.rings.map((r, i) => `<span class="knob-ring" data-ring="${esc2(r.id)}"${r.bipolar ? " data-bipolar" : ""} title="${esc2(r.label ?? r.id)}" style="--knob-ring: ${i + 1}; --knob-ring-color: ${esc2(colorOf(r, i))}"></span>`).join("");
  const ticks = ticksOf(el2).map((t) => `<span class="knob-tick" style="--knob-t: ${round4(t)}"></span>`).join("");
  const id = rt.dial.getAttribute("data-describes") ?? "";
  dfDollar(rt.dial).html(`${markup}${ticks}<span class="knob-track"></span><span class="knob-face"><span class="knob-pointer"></span></span><span class="knob-rings-text" id="${esc2(id)}">${esc2(ringsText(rt.rings))}</span>`);
  rt.dial.style.setProperty("--knob-rings", String(n));
  if (el2.hasAttribute("data-radius"))
    rt.dial.style.setProperty("--knob-radius", `${Math.max(8, num2(el2.getAttribute("data-radius"), 8))}px`);
}
function redraw(el2) {
  renderDial(el2);
  show(el2, runtimeOf(el2).value, true, false);
}
function paint(el2) {
  const rt = runtimeOf(el2);
  const dial = rt.dial;
  const origin = el2.hasAttribute("data-origin") ? positionAt(el2, num2(el2.getAttribute("data-origin"), 0)) : 0;
  dial.style.setProperty("--knob-p", round4(rt.p));
  dial.style.setProperty("--knob-o", round4(origin));
  let effective2 = rt.p;
  let modulated = false;
  dfDollar(dial).children(".knob-ring").each((i, ring) => {
    const r = rt.rings[i];
    if (!r)
      return;
    const reach2 = Math.abs(r.amount);
    const from = r.bipolar ? rt.p - reach2 : Math.min(rt.p, rt.p + r.amount);
    const to = r.bipolar ? rt.p + reach2 : Math.max(rt.p, rt.p + r.amount);
    ring.style.setProperty("--knob-from", round4(clamp(from, 0, 1)));
    ring.style.setProperty("--knob-to", round4(clamp(to, 0, 1)));
    const out = rt.live.get(r.id);
    if (out === void 0) {
      if (ring.hasAttribute("data-live"))
        dfDollar(ring).attr("data-live", null);
      return;
    }
    const at = clamp(rt.p + r.amount * out, 0, 1);
    effective2 += r.amount * out;
    modulated = true;
    ring.style.setProperty("--knob-at-lo", round4(Math.min(rt.p, at)));
    ring.style.setProperty("--knob-at-hi", round4(Math.max(rt.p, at)));
    if (!ring.hasAttribute("data-live"))
      dfDollar(ring).attr("data-live", "");
  });
  dial.style.setProperty("--knob-e", round4(clamp(effective2, 0, 1)));
  if (dial.hasAttribute("data-modulated") !== modulated)
    dfDollar(dial).attr("data-modulated", modulated ? "" : null);
  const text2 = textOf(el2, rt.value);
  if (rt.input.getAttribute("aria-valuetext") !== text2)
    dfDollar(rt.input).attr("aria-valuetext", text2);
  dfDollar(el2).find(".knob-value").each((_i, out) => {
    if (dfDollar(out).text() !== text2)
      dfDollar(out).text(text2);
  });
}
function show(el2, v, committed, emit = true) {
  const rt = runtimeOf(el2);
  const value = settle(el2, v);
  const changed = value !== rt.value;
  rt.value = value;
  rt.p = positionAt(el2, value);
  if (rt.input.value !== String(value))
    rt.input.value = String(value);
  paint(el2);
  if (!emit) {
    if (committed)
      rt.committed = value;
    return;
  }
  const done = committed && value !== rt.committed;
  if (!changed && !done)
    return;
  rt.writing = true;
  try {
    if (changed)
      rt.input.dispatchEvent(new Event("input", { bubbles: true }));
    if (done) {
      rt.committed = value;
      rt.input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  } finally {
    rt.writing = false;
  }
  el2.dispatchEvent(new CustomEvent("knob-change", {
    bubbles: true,
    detail: { value, position: Math.round(rt.p * 1e4) / 1e4, text: textOf(el2, value), committed }
  }));
}
var defaultOf = (el2) => num2(el2.getAttribute("data-default"), num2(runtimeOf(el2).input.defaultValue, rangeOf(el2, runtimeOf(el2).input).min));
function applyMarkup(el2, stateName) {
  const input2 = inputOf(el2);
  if (!input2)
    return;
  if (stateName === "disabled") {
    if (!input2.hasAttribute("disabled"))
      dfDollar(input2).attr("disabled", "");
  } else if (input2.hasAttribute("disabled"))
    dfDollar(input2).attr("disabled", null);
}
function triggerStateChange(el2, stateName, incoming) {
  applyMarkup(el2, stateName);
  const rt = runtimeOf(el2);
  if (!rt)
    return void 0;
  if (stateName !== "adjusting" && rt.drag)
    endDrag(el2, false, false);
  if (stateName !== "adjusting")
    rt.dial.style.removeProperty("--knob-reach");
  if ("value" in incoming)
    show(el2, num2(incoming.value, rt.value), true);
  return void 0;
}
var knobApi = componentState2({
  component: "knob",
  states: knobStates,
  // the config is the value: a state change keeps it unless it names another
  mergeConfig: true,
  apply: (el2, state2, _previous, incoming) => triggerStateChange(el2, state2.name, incoming),
  // the user turns the knob without setState; a disabled input is the disabled state
  read: (el2, state2) => {
    const rt = runtimeOf(el2);
    if (!rt)
      return state2;
    const name = rt.input.disabled ? "disabled" : state2.name === "disabled" ? "default" : state2.name;
    if (name === state2.name && state2.config.value === rt.value)
      return state2;
    return { name, config: { ...state2.config, value: rt.value } };
  },
  markup: (el2, state2) => applyMarkup(el2, state2.name),
  events: ["input", "change"]
});
df$.knobApi = knobApi;
df$.knobStates = knobStates;
function speedAt(d, e) {
  const dist = Math.hypot(e.clientX - d.cx, e.clientY - d.cy);
  return dist <= d.radius ? 1 : Math.max(MIN_SPEED, d.radius / dist);
}
function reach(el2, e) {
  const rt = runtimeOf(el2);
  if (!rt.drag)
    return;
  const dist = Math.hypot(e.clientX - rt.drag.cx, e.clientY - rt.drag.cy);
  rt.dial.style.setProperty("--knob-reach", `${Math.round(dist)}px`);
}
var radiusOf = (el2, box) => Math.max(8, num2(el2.getAttribute("data-radius"), box.width));
function onPointerDown(el2, e) {
  const rt = runtimeOf(el2);
  if (!rt || rt.input.disabled || e.button !== 0)
    return;
  e.preventDefault();
  rt.input.focus({ preventScroll: true, focusVisible: false });
  if (e.ctrlKey || e.metaKey) {
    show(el2, defaultOf(el2), true);
    return;
  }
  const box = rt.dial.getBoundingClientRect();
  rt.drag = {
    id: e.pointerId,
    x: e.clientX,
    p: rt.p,
    start: rt.value,
    cx: box.left + box.width / 2,
    cy: box.top + box.height / 2,
    radius: radiusOf(el2, box)
  };
  rt.dial.style.setProperty("--knob-radius", `${Math.round(rt.drag.radius)}px`);
  try {
    rt.dial.setPointerCapture(e.pointerId);
  } catch {
  }
  el2.api?.setState("adjusting");
  reach(el2, e);
}
function onPointerMove(el2, e) {
  const rt = runtimeOf(el2);
  const d = rt?.drag;
  if (!d || e.pointerId !== d.id)
    return;
  const dx = e.clientX - d.x;
  d.x = e.clientX;
  const travel = Math.max(20, num2(el2.getAttribute("data-travel"), 200));
  d.p = clamp(d.p + dx / travel * speedAt(d, e) * (e.shiftKey ? 0.1 : 1), 0, 1);
  reach(el2, e);
  show(el2, valueAt2(el2, d.p), false);
}
function endDrag(el2, cancel, rest = true) {
  const rt = runtimeOf(el2);
  const d = rt.drag;
  if (!d)
    return;
  rt.drag = null;
  try {
    if (rt.dial.hasPointerCapture(d.id))
      rt.dial.releasePointerCapture(d.id);
  } catch {
  }
  show(el2, cancel ? d.start : rt.value, true);
  if (rest && el2.dataset.stateName === "adjusting")
    el2.api?.setState("default");
}
function onKey(el2, e) {
  const rt = runtimeOf(el2);
  if (!rt || rt.input.disabled || e.altKey || e.ctrlKey || e.metaKey)
    return;
  if (e.key === "Escape") {
    if (!rt.drag)
      return;
    e.preventDefault();
    endDrag(el2, true);
    return;
  }
  const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  const step = Number(rt.input.getAttribute("step"));
  let value = null;
  if (dir && step > 0)
    value = rt.value + dir * step * Math.sign(rangeOf(el2, rt.input).max - rangeOf(el2, rt.input).min || 1);
  else if (dir)
    value = valueAt2(el2, rt.p + dir * (e.shiftKey ? FINE_STEP : KEY_STEP));
  else if (e.key === "PageUp" || e.key === "PageDown")
    value = valueAt2(el2, rt.p + (e.key === "PageUp" ? PAGE_STEP : -PAGE_STEP));
  else if (e.key === "Home" || e.key === "End")
    value = valueAt2(el2, e.key === "Home" ? 0 : 1);
  else if (e.key === "Delete" || e.key === "Backspace")
    value = defaultOf(el2);
  else if (e.key === "Enter" && !rt.drag) {
    e.preventDefault();
    openEditor(el2);
    return;
  }
  if (value === null)
    return;
  e.preventDefault();
  if (rt.drag)
    rt.drag.p = positionAt(el2, settle(el2, value));
  show(el2, value, true);
}
function editScaleOf(el2) {
  const format2 = el2.getAttribute("data-format") ?? "number";
  if (format2 === "percent")
    return { factor: 100, unit: "%" };
  if (format2 === "time")
    return { factor: 1, unit: "s" };
  return { factor: 1, unit: el2.getAttribute("data-unit") ?? "" };
}
function openEditor(el2) {
  const rt = runtimeOf(el2);
  if (!rt || rt.input.disabled || rt.editor)
    return;
  const { factor, unit } = editScaleOf(el2);
  const r = rangeOf(el2, rt.input);
  const step = Number(rt.input.getAttribute("step"));
  const id = `${rt.dial.getAttribute("data-describes") ?? "knob"}-edit`;
  const name = dfDollar(el2).find(".knob-label").text().trim() || rt.input.getAttribute("aria-label") || "Value";
  const typed = (v) => String(tidy(v * factor));
  const editor = dfDollar(`<div class="number-input knob-editor" data-size="xs"><input type="number" id="${esc2(id)}" min="${typed(Math.min(r.min, r.max))}" max="${typed(Math.max(r.min, r.max))}" step="${step > 0 ? typed(step) : "any"}" value="${typed(rt.value)}" aria-label="${esc2(name)}" enterkeyhint="done" />${unit ? `<label class="number-input-unit" for="${esc2(id)}">${esc2(unit)}</label>` : ""}</div>`).get(0);
  const output = dfDollar(el2).find(".knob-value").get(0);
  const middle = output ? output.offsetTop + output.offsetHeight / 2 : rt.dial.offsetTop + rt.dial.offsetHeight + 16;
  editor.style.setProperty("top", `${middle}px`);
  if (output)
    output.style.setProperty("visibility", "hidden");
  dfDollar(el2).append(editor);
  rt.editor = editor;
  const field = dfDollar(editor).find("input").get(0);
  const close = (commit, back) => {
    if (rt.editor !== editor)
      return;
    rt.editor = null;
    const n = field.valueAsNumber;
    editor.remove();
    if (output)
      output.style.removeProperty("visibility");
    if (commit && Number.isFinite(n))
      show(el2, n / factor, true);
    if (back)
      rt.input.focus({ preventScroll: true });
  };
  dfDollar(field).on("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== "Escape")
      return;
    e.preventDefault();
    e.stopPropagation();
    close(e.key === "Enter", true);
  });
  dfDollar(field).on("blur", () => close(true, false));
  field.focus({ preventScroll: true });
  field.select();
}
function init() {
  dfDollar(".knob:not([data-init])").toArray().forEach((el2) => {
    el2.dataset.init = "";
    const input2 = inputOf(el2);
    if (!input2)
      return;
    if (!input2.hasAttribute("step")) {
      dfDollar(input2).attr("step", "any");
      if (input2.hasAttribute("value"))
        input2.value = input2.defaultValue;
    }
    let data = null;
    try {
      data = JSON.parse(dfDollar(el2).children("script.knob-rings").text() || "null");
    } catch {
      data = null;
    }
    const id = `knob-rings-${++rings}`;
    const dial = dfDollar(`<span class="knob-dial" aria-hidden="true" data-describes="${id}"></span>`).get(0);
    dfDollar(input2).before(dial);
    const described2 = (input2.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    dfDollar(input2).attr("aria-describedby", [...described2, id].join(" "));
    const rt = {
      input: input2,
      dial,
      value: NaN,
      p: 0,
      committed: NaN,
      rings: ringsOf(data),
      live: /* @__PURE__ */ new Map(),
      drag: null,
      writing: false,
      editor: null
    };
    el2._knob = rt;
    renderDial(el2);
    show(el2, num2(input2.value, defaultOf(el2)), true, false);
    bindComponent2(el2, knobApi, { name: input2.disabled ? "disabled" : "default", config: { value: rt.value } });
    dfDollar(dial).on("pointerdown", (e) => onPointerDown(el2, e));
    dfDollar(dial).on("pointermove", (e) => onPointerMove(el2, e));
    dfDollar(dial).on("pointerup", () => endDrag(el2, false));
    dfDollar(dial).on("pointercancel", () => endDrag(el2, false));
    dfDollar(dial).on("lostpointercapture", () => endDrag(el2, false));
    dfDollar(dial).on("dblclick", () => {
      if (!input2.disabled)
        show(el2, defaultOf(el2), true);
    });
    dfDollar(input2).on("keydown", (e) => onKey(el2, e));
    dfDollar(el2).on("dblclick", (e) => {
      if (e.target.closest?.(".knob-value"))
        openEditor(el2);
    });
    dfDollar(input2).on("input", () => {
      if (!rt.writing && Number(input2.value) !== rt.value)
        show(el2, num2(input2.value, rt.value), true, false);
    });
    if (input2.form)
      dfDollar(input2.form).on("reset", () => {
        setTimeout(() => show(el2, num2(input2.value, defaultOf(el2)), true, false));
      });
    const again = () => redraw(el2);
    new MutationObserver(again).observe(el2, {
      attributes: true,
      attributeFilter: [
        "data-scale",
        "data-exponent",
        "data-origin",
        "data-unit",
        "data-format",
        "data-decimals",
        "data-ticks"
      ]
    });
    new MutationObserver(again).observe(input2, { attributes: true, attributeFilter: ["min", "max", "step"] });
  });
}
var resolve = (target) => {
  const el2 = typeof target === "string" ? dfDollar(target).get(0) : target;
  const knob2 = el2?.closest?.(".knob");
  return knob2?._knob ? knob2 : void 0;
};
df$.knob = {
  /**
   * The knob's value, or set it (setState with { value }: settled on the range and step, the change told).
   * @param target - the .knob element, its input, or a selector of either
   * @param value - the value to set; leave it out to read
   * @returns the value now; NaN for an unknown element
   */
  value: (target, value) => {
    const el2 = resolve(target);
    if (!el2)
      return NaN;
    if (value !== void 0)
      el2.api?.setState(el2.dataset.stateName === "disabled" ? "disabled" : "default", { value });
    return runtimeOf(el2).value;
  },
  /**
   * Where the value stands on the knob's turn.
   * @param target - the .knob element, its input, or a selector of either
   * @returns the position, 0 (the start of the turn) to 1 (its end); NaN for an unknown element
   */
  position: (target) => {
    const el2 = resolve(target);
    return el2 ? runtimeOf(el2).p : NaN;
  },
  /**
   * Back to the default value (data-default, else the input's authored value) - what a double click does.
   * @param target - the .knob element, its input, or a selector of either
   * @returns the value now; NaN for an unknown element
   */
  reset: (target) => {
    const el2 = resolve(target);
    if (!el2)
      return NaN;
    show(el2, defaultOf(el2), true);
    return runtimeOf(el2).value;
  },
  /**
   * The rings around the knob, or replace them - the live values of the sources that stay are kept.
   * @param target - the .knob element, its input, or a selector of either
   * @param list - the new rings; leave it out to read
   * @returns a copy of the rings now
   */
  rings: (target, list) => {
    const el2 = resolve(target);
    if (!el2)
      return [];
    const rt = runtimeOf(el2);
    if (list !== void 0) {
      rt.rings = ringsOf(list);
      for (const id of rt.live.keys())
        if (!rt.rings.some((r) => r.id === id))
          rt.live.delete(id);
      renderDial(el2);
      paint(el2);
    }
    return rt.rings.map((r) => ({ ...r }));
  },
  /**
   * The live outputs of the sources - each ring shows how far its source moves the knob now, the value ring the
   * effective value. A unipolar source runs from 0 to 1, a bipolar one from -1 to 1.
   * @param target - the .knob element, its input, or a selector of either
   * @param values - the outputs by ring id (null for a ring: no live value); null: none at all
   * @returns the effective value - the knob's value moved by every live source, inside its range
   */
  modulate: (target, values) => {
    const el2 = resolve(target);
    if (!el2)
      return NaN;
    const rt = runtimeOf(el2);
    if (values === null)
      rt.live.clear();
    else
      for (const [id, out] of Object.entries(values ?? {})) {
        const ring = rt.rings.find((r) => r.id === id);
        if (!ring || out === null || !Number.isFinite(Number(out)))
          rt.live.delete(id);
        else
          rt.live.set(id, clamp(Number(out), ring.bipolar ? -1 : 0, 1));
      }
    paint(el2);
    let p = rt.p;
    for (const r of rt.rings)
      p += r.amount * (rt.live.get(r.id) ?? 0);
    return settle(el2, valueAt2(el2, clamp(p, 0, 1)));
  },
  /**
   * Add a scale knobs name in data-scale - the knobs on it are drawn again.
   * @param name - the scale's name
   * @param scale - its value() and position(), each the inverse of the other
   */
  scale: (name, scale) => {
    if (!name || typeof scale?.value !== "function" || typeof scale?.position !== "function")
      return;
    SCALES[name] = scale;
    for (const el2 of dfDollar(`.knob[data-init][data-scale="${CSS.escape(name)}"]`).toArray())
      if (el2._knob)
        redraw(el2);
  },
  /**
   * Add a format knobs name in data-format - the knobs in it write their values again.
   * @param name - the format's name
   * @param format - the value's text, from the value and the knob's unit, decimals, locale and range
   */
  format: (name, format2) => {
    if (!name || typeof format2 !== "function")
      return;
    FORMATS[name] = format2;
    for (const el2 of dfDollar(`.knob[data-init][data-format="${CSS.escape(name)}"]`).toArray())
      if (el2._knob)
        paint(el2);
  }
};
init();
new MutationObserver(init).observe(document, { childList: true, subtree: true });

// node_modules/defuss-shadcn/dist/components/envelope/envelope.js
var __df$core2 = globalThis.df$;
var __df$shared2 = __df$core2 && __df$core2.shadcn && __df$core2.shadcn.shared;
if (!__df$shared2 || __df$shared2.abi !== "0.10.2") {
  throw new Error(
    "defuss-shadcn: runtime incomplete; load core before component scripts, or load all alone"
  );
}
var { defussGlobals: defussGlobals3, defussQuery: defussQuery3, componentState: componentState3, bindComponent: bindComponent3, textLocale: textLocale3 } = __df$shared2;
var df$2 = defussGlobals3();
var dfDollar2 = defussQuery3();
var envelopeStates = ["default", "playing", "editing", "disabled"];
var MAX_TIME = 32;
var F_MIN = 20;
var F_MAX = 2e4;
var SAMPLES = 256;
var BAND_TYPES = ["lowpass", "highpass", "bandpass", "lowshelf", "highshelf", "peaking", "notch", "allpass"];
var TYPE_NAMES = {
  lowpass: "Low pass",
  highpass: "High pass",
  bandpass: "Band pass",
  lowshelf: "Low shelf",
  highshelf: "High shelf",
  peaking: "Bell",
  notch: "Notch",
  allpass: "All pass"
};
var STAGES = ["delay", "attack", "hold", "decay", "sustain", "release"];
var STAGE_NAMES = {
  delay: "Delay",
  attack: "Attack",
  hold: "Hold",
  decay: "Decay",
  sustain: "Sustain",
  release: "Release"
};
var PHASE_MARKS = {
  delay: "Dly",
  attack: "A",
  hold: "H",
  decay: "D",
  sustain: "S",
  release: "R"
};
var THEME_COLORS2 = /^(chart-[1-5]|primary|destructive|foreground|muted-foreground)$/;
var DEFAULTS = {
  adsr: { attack: 0.01, decay: 0.3, sustain: 0.7, release: 0.5 },
  dynamics: { threshold: -18, ratio: 4, knee: 6, makeup: 0, attack: 0.01, release: 0.1 }
};
var described = 0;
var clamp2 = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
var num3 = (v, fallback) => {
  const n = typeof v === "number" ? v : v === null || v === void 0 || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
var esc3 = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
var tidy2 = (v) => Number(v.toPrecision(6));
var r1 = (v) => String(Math.round(v * 10) / 10);
var runtimeOf2 = (el2) => el2._envelope;
var kindOf = (el2) => {
  const k = el2.getAttribute("data-kind");
  return k === "dynamics" || k === "filter" ? k : "adsr";
};
function shape(t, curve) {
  const k = curve * 8;
  if (Math.abs(k) < 1e-4)
    return t;
  return (1 - Math.exp(-k * t)) / (1 - Math.exp(-k));
}
var bendFor = (share) => clamp2(2 * Math.log(share / (1 - share)) / 8, -1, 1);
function levelAt(p, t, gateOff, v0 = 0) {
  const held2 = (s) => {
    let u = s;
    const delay2 = p.delay ?? 0;
    if (u < delay2)
      return { value: v0, phase: "delay" };
    u -= delay2;
    if (u < p.attack)
      return { value: v0 + (1 - v0) * shape(u / p.attack, p.attackCurve), phase: "attack" };
    u -= p.attack;
    const hold = p.hold ?? 0;
    if (u < hold)
      return { value: 1, phase: "hold" };
    u -= hold;
    if (u < p.decay)
      return { value: 1 + (p.sustain - 1) * shape(u / p.decay, p.decayCurve), phase: "decay" };
    return { value: p.sustain, phase: "sustain" };
  };
  if (t < 0)
    return { value: v0, phase: "idle" };
  if (gateOff === null || t < gateOff)
    return held2(t);
  const from = held2(gateOff).value;
  const r = t - gateOff;
  if (r >= p.release || from <= 0)
    return { value: 0, phase: "idle" };
  return { value: from * (1 - shape(r / p.release, p.releaseCurve)), phase: "release" };
}
var sustainStart = (p) => (p.delay ?? 0) + p.attack + (p.hold ?? 0) + p.decay;
function staticCurve(p, x) {
  const over = x - p.threshold;
  const w = p.knee;
  if (2 * over < -w)
    return x;
  if (w > 0 && 2 * Math.abs(over) <= w)
    return x + (1 / p.ratio - 1) * (over + w / 2) ** 2 / (2 * w);
  return p.threshold + over / p.ratio;
}
var audio;
var biquad = null;
var freqs = null;
function frequencies() {
  if (!freqs) {
    freqs = new Float32Array(SAMPLES);
    for (let i = 0; i < SAMPLES; i++)
      freqs[i] = F_MIN * (F_MAX / F_MIN) ** (i / (SAMPLES - 1));
  }
  return freqs;
}
var stages = (b) => b.type === "lowpass" || b.type === "highpass" ? Math.round(b.slope / 12) : 1;
function bandDb(b, at) {
  const out = new Float32Array(at.length);
  if (audio === void 0) {
    try {
      audio = new OfflineAudioContext(1, 128, 48e3);
      biquad = audio.createBiquadFilter();
    } catch {
      audio = null;
    }
  }
  if (!biquad)
    return out;
  biquad.type = b.type;
  biquad.frequency.value = b.frequency;
  biquad.Q.value = b.Q;
  biquad.gain.value = b.gain;
  const mag = new Float32Array(at.length);
  biquad.getFrequencyResponse(at, mag, new Float32Array(at.length));
  const n = stages(b);
  for (let i = 0; i < at.length; i++)
    out[i] = Math.max(-120, 20 * Math.log10(mag[i] || 1e-6) * n);
  return out;
}
function bandY(b) {
  if (b.type === "peaking")
    return b.gain;
  if (b.type === "lowshelf" || b.type === "highshelf")
    return b.gain / 2;
  if (b.type === "lowpass" || b.type === "highpass")
    return b.Q * stages(b);
  return 0;
}
var QS = { cut: [-12, 24], q: [0.1, 24] };
var isCut = (t) => t === "lowpass" || t === "highpass";
var hasGain = (t) => t === "peaking" || t === "lowshelf" || t === "highshelf";
var hasQ = (t) => t !== "lowshelf" && t !== "highshelf";
function bandOf(raw) {
  if (!raw || typeof raw !== "object")
    return null;
  const r = raw;
  const type = BAND_TYPES.includes(String(r.type)) ? String(r.type) : "peaking";
  const [qlo, qhi] = isCut(type) ? QS.cut : QS.q;
  const band = {
    type,
    frequency: tidy2(clamp2(num3(r.frequency, 1e3), F_MIN, F_MAX)),
    Q: hasQ(type) ? tidy2(clamp2(num3(r.Q, isCut(type) ? 0 : 1), qlo, qhi)) : 1,
    gain: hasGain(type) ? tidy2(clamp2(num3(r.gain, 0), -24, 24)) : 0,
    slope: isCut(type) ? clamp2(Math.round(num3(r.slope, 12) / 12) * 12, 12, 48) : 12,
    on: r.on !== false
  };
  const out = {};
  if (typeof r.id === "string" && r.id)
    out.id = r.id;
  if (typeof r.label === "string" && r.label)
    out.label = r.label;
  Object.assign(out, band);
  if (typeof r.color === "string" && r.color)
    out.color = r.color;
  return out;
}
function paramsOf(kind, raw, base2) {
  const r = raw && typeof raw === "object" ? raw : {};
  if (kind === "filter") {
    const list = Array.isArray(r.bands) ? r.bands : base2 ? base2.bands : [];
    return { bands: list.map(bandOf).filter((b2) => !!b2) };
  }
  const b = base2 ?? DEFAULTS[kind];
  const pick = (key, lo, hi, fallback) => tidy2(clamp2(num3(r[key], num3(b[key], fallback)), lo, hi));
  if (kind === "dynamics")
    return {
      threshold: pick("threshold", -96, 0, -18),
      ratio: pick("ratio", 1, 100, 4),
      knee: pick("knee", 0, 24, 6),
      makeup: pick("makeup", -24, 24, 0),
      attack: pick("attack", 0, 1, 0.01),
      release: pick("release", 0, 5, 0.1)
    };
  const out = {};
  const has = (key) => key in r || (base2 ? base2[key] !== void 0 : false);
  if (has("delay"))
    out.delay = pick("delay", 0, MAX_TIME, 0);
  out.attack = pick("attack", 0, MAX_TIME, 0.01);
  if (has("hold"))
    out.hold = pick("hold", 0, MAX_TIME, 0);
  out.decay = pick("decay", 0, MAX_TIME, 0.3);
  out.sustain = pick("sustain", 0, 1, 0.7);
  out.release = pick("release", 0, MAX_TIME, 0.5);
  out.attackCurve = pick("attackCurve", -1, 1, 0);
  out.decayCurve = pick("decayCurve", -1, 1, 0);
  out.releaseCurve = pick("releaseCurve", -1, 1, 0);
  return out;
}
var clone = (p) => JSON.parse(JSON.stringify(p));
var keyOf = (b, i) => b.id ?? String(i + 1);
function liveBand(rt, b, i) {
  const m = rt.mod.get(keyOf(b, i));
  return m ? bandOf({ ...b, ...m }) ?? b : b;
}
var fmt = (locale, o) => new Intl.NumberFormat(locale, o);
function timeText(locale, s) {
  if (s <= 0)
    return `0 ms`;
  if (s < 1)
    return `${fmt(locale, { maximumSignificantDigits: 3 }).format(s * 1e3)} ms`;
  return `${fmt(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(s)} s`;
}
var pctText = (locale, v) => fmt(locale, { style: "percent" }).format(v);
var dbText = (locale, v) => `${fmt(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" }).format(v)} dB`;
var bendText = (locale, v) => fmt(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" }).format(v);
var ratioText = (locale, v) => v >= 100 ? "\u221E:1" : `${fmt(locale, { maximumFractionDigits: v < 10 ? 1 : 0 }).format(v)}:1`;
function hzText(locale, f) {
  if (f < 1e3)
    return `${fmt(locale, { maximumSignificantDigits: 3 }).format(f)} Hz`;
  return `${fmt(locale, { maximumSignificantDigits: 3 }).format(f / 1e3)} kHz`;
}
var qText = (locale, q) => `Q ${fmt(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(q)}`;
var bandName = (b, i) => b.label ?? `${TYPE_NAMES[b.type]} ${i + 1}`;
function bandText(locale, b) {
  const parts2 = [hzText(locale, b.frequency)];
  if (hasGain(b.type))
    parts2.push(dbText(locale, b.gain));
  if (isCut(b.type))
    parts2.push(`${b.slope} dB/oct`, `resonance ${dbText(locale, b.Q)}`);
  else if (hasQ(b.type))
    parts2.push(qText(locale, b.Q));
  if (!b.on)
    parts2.push("off");
  return parts2.join(", ");
}
function summary(el2) {
  const rt = runtimeOf2(el2);
  const locale = textLocale3(el2);
  if (rt.kind === "filter") {
    const bands = rt.params.bands;
    return bands.length ? bands.map((b, i) => `${bandName(b, i)}: ${TYPE_NAMES[b.type].toLowerCase()}, ${bandText(locale, b)}`).join("; ") : "No bands";
  }
  if (rt.kind === "dynamics") {
    const p2 = rt.params;
    return `Threshold ${dbText(locale, p2.threshold)}, ratio ${ratioText(locale, p2.ratio)}, knee ${fmt(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(p2.knee)} dB, makeup ${dbText(locale, p2.makeup)}, attack ${timeText(locale, p2.attack)}, release ${timeText(locale, p2.release)}`;
  }
  const p = rt.params;
  const parts2 = [];
  if (p.delay !== void 0)
    parts2.push(`delay ${timeText(locale, p.delay)}`);
  parts2.push(`attack ${timeText(locale, p.attack)}`);
  if (p.hold !== void 0)
    parts2.push(`hold ${timeText(locale, p.hold)}`);
  parts2.push(`decay ${timeText(locale, p.decay)}`, `sustain ${pctText(locale, p.sustain)}`, `release ${timeText(locale, p.release)}`);
  const s = parts2.join(", ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function colorOf2(color, i) {
  if (color && THEME_COLORS2.test(color))
    return `var(--${color})`;
  if (color && globalThis.CSS?.supports?.("color", color))
    return color;
  return `var(--chart-${i % 5 + 1})`;
}
function viewOf(el2, p, kind) {
  const range = Math.abs(num3(el2.getAttribute("data-range"), kind === "dynamics" ? 60 : 24)) || 24;
  if (kind !== "adsr")
    return { T: 1, sustainWidth: 0, floor: -range, range };
  const a = p;
  const span = sustainStart(a) + a.release;
  const sustainWidth = Math.max(span * 0.25, 0.05);
  const T = Math.max(span + sustainWidth, num3(el2.getAttribute("data-length"), 0));
  return { T, sustainWidth, floor: -range, range };
}
var gateAt = (p, v) => sustainStart(p) + v.sustainWidth;
var fxFreq = (f) => Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN);
var freqFx = (fx) => F_MIN * (F_MAX / F_MIN) ** fx;
function handlesOf(el2) {
  const rt = runtimeOf2(el2);
  const v = rt.view;
  const locale = textLocale3(el2);
  const time = (key, from) => ({
    setX: (fx) => set(el2, { [key]: Math.max(0, fx * v.T - from()) }, key),
    keyX: (dir, fine) => {
      const now = rt.params[key] ?? 0;
      const f = fine ? 1.01 : 1.1;
      set(el2, { [key]: dir > 0 ? Math.max(1e-3, now * f) : now < 11e-4 ? 0 : now / f }, key);
    }
  });
  if (rt.kind === "adsr") {
    const p = rt.params;
    const d = p.delay ?? 0;
    const peak = d + p.attack;
    const held2 = peak + (p.hold ?? 0);
    const sus = held2 + p.decay;
    const gate2 = gateAt(p, v);
    const out = [];
    const bend = (key, label, t, y, share) => out.push({
      id: key,
      label,
      x: t / v.T,
      y,
      text: `${label} ${bendText(locale, p[key])}`,
      now: p[key],
      min: -1,
      max: 1,
      setY: (fy) => set(el2, { [key]: bendFor(clamp2(share(fy), 0.02, 0.98)) }, key),
      keyY: (dir, fine) => set(el2, { [key]: clamp2(p[key] + dir * (fine ? 0.01 : 0.05), -1, 1) }, key),
      keyX: (dir, fine) => set(el2, { [key]: clamp2(p[key] + dir * (fine ? 0.01 : 0.05), -1, 1) }, key)
    });
    if (p.delay !== void 0)
      out.push({
        id: "delay",
        label: "Delay",
        x: d / v.T,
        y: 0,
        text: `Delay ${timeText(locale, d)}`,
        now: d,
        min: 0,
        max: MAX_TIME,
        ...time("delay", () => 0)
      });
    out.push({
      id: "attack",
      label: "Attack",
      x: peak / v.T,
      y: 1,
      text: `Attack ${timeText(locale, p.attack)}`,
      now: p.attack,
      min: 0,
      max: MAX_TIME,
      ...time("attack", () => d)
    });
    if (p.attack > 0)
      bend("attackCurve", "Attack curve", d + p.attack / 2, shape(0.5, p.attackCurve), (fy) => fy);
    if (p.hold !== void 0)
      out.push({
        id: "hold",
        label: "Hold",
        x: held2 / v.T,
        y: 1,
        text: `Hold ${timeText(locale, p.hold)}`,
        now: p.hold,
        min: 0,
        max: MAX_TIME,
        ...time("hold", () => peak)
      });
    out.push({
      id: "decay",
      label: "Decay and sustain",
      x: sus / v.T,
      y: p.sustain,
      text: `Decay ${timeText(locale, p.decay)}, sustain ${pctText(locale, p.sustain)}`,
      now: p.decay,
      min: 0,
      max: MAX_TIME,
      ...time("decay", () => held2),
      setY: (fy) => set(el2, { sustain: clamp2(fy, 0, 1) }, "sustain"),
      keyY: (dir, fine) => set(el2, { sustain: clamp2(p.sustain + dir * (fine ? 1e-3 : 0.01), 0, 1) }, "sustain")
    });
    if (p.decay > 0 && p.sustain < 0.999)
      bend("decayCurve", "Decay curve", held2 + p.decay / 2, 1 + (p.sustain - 1) * shape(0.5, p.decayCurve), (fy) => (1 - fy) / (1 - p.sustain));
    out.push({
      id: "release",
      label: "Release",
      x: (gate2 + p.release) / v.T,
      y: 0,
      text: `Release ${timeText(locale, p.release)}`,
      now: p.release,
      min: 0,
      max: MAX_TIME,
      ...time("release", () => gateAt(rt.params, v))
    });
    if (p.release > 0 && p.sustain > 1e-3)
      bend("releaseCurve", "Release curve", gate2 + p.release / 2, p.sustain * (1 - shape(0.5, p.releaseCurve)), (fy) => 1 - fy / p.sustain);
    return out;
  }
  if (rt.kind === "dynamics") {
    const p = rt.params;
    const span = -v.floor;
    const fy = (db2) => (db2 - v.floor) / span;
    const out0 = staticCurve(p, 0) + p.makeup;
    return [
      {
        id: "threshold",
        label: "Threshold",
        x: fy(p.threshold),
        y: fy(staticCurve(p, p.threshold) + p.makeup),
        text: `Threshold ${dbText(locale, p.threshold)}`,
        now: p.threshold,
        min: v.floor,
        max: 0,
        setX: (fx) => set(el2, { threshold: clamp2(v.floor + fx * span, v.floor, 0) }, "threshold"),
        keyX: (dir, fine) => set(el2, { threshold: clamp2(p.threshold + dir * (fine ? 0.1 : 1), v.floor, 0) }, "threshold"),
        keyY: (dir, fine) => set(el2, { knee: clamp2(p.knee + dir * (fine ? 0.1 : 1), 0, 24) }, "knee")
      },
      {
        id: "ratio",
        label: "Ratio",
        x: 1,
        y: fy(out0),
        text: `Ratio ${ratioText(locale, p.ratio)}`,
        now: p.ratio,
        min: 1,
        max: 100,
        setY: (fyv) => {
          const o = v.floor + fyv * span - p.makeup;
          const ratio = o <= p.threshold + 0.01 ? 100 : o >= 0 ? 1 : -p.threshold / (o - p.threshold);
          set(el2, { ratio: clamp2(ratio, 1, 100) }, "ratio");
        },
        keyY: (dir, fine) => {
          const f = fine ? 1.01 : 1.1;
          set(el2, { ratio: clamp2(dir < 0 ? p.ratio * f : p.ratio / f, 1, 100) }, "ratio");
        }
      }
    ];
  }
  const bands = rt.params.bands;
  const R = v.range;
  return bands.map((b, i) => {
    const key = keyOf(b, i);
    const put2 = (patch, param) => {
      const next = rt.params.bands.map((x, j) => j === i ? { ...x, ...patch } : x);
      set(el2, { bands: next }, `${key}.${param}`);
    };
    const yParam = (dbv) => {
      if (b.type === "peaking")
        return { gain: clamp2(dbv, -24, 24) };
      if (b.type === "lowshelf" || b.type === "highshelf")
        return { gain: clamp2(dbv * 2, -24, 24) };
      if (isCut(b.type))
        return { Q: clamp2(dbv / stages(b), QS.cut[0], QS.cut[1]) };
      return null;
    };
    const q = (dir, fine) => {
      if (!hasQ(b.type))
        return;
      if (isCut(b.type))
        put2({ Q: clamp2(b.Q + dir * (fine ? 0.1 : 0.5), QS.cut[0], QS.cut[1]) }, "Q");
      else
        put2({ Q: clamp2(b.Q * (dir > 0 ? fine ? 1.01 : 1.1 : 1 / (fine ? 1.01 : 1.1)), QS.q[0], QS.q[1]) }, "Q");
    };
    return {
      id: key,
      label: bandName(b, i),
      x: fxFreq(b.frequency),
      y: (clamp2(bandY(b), -R, R) + R) / (2 * R),
      text: `${bandName(b, i)} ${bandText(locale, b)}`,
      now: b.frequency,
      min: F_MIN,
      max: F_MAX,
      color: colorOf2(b.color, i),
      off: !b.on,
      setX: (fx) => put2({ frequency: clamp2(freqFx(fx), F_MIN, F_MAX) }, "frequency"),
      setY: (fy) => {
        const patch = yParam(fy * 2 * R - R);
        if (patch)
          put2(patch, Object.keys(patch)[0]);
      },
      keyX: (dir, fine) => put2({ frequency: clamp2(b.frequency * 2 ** (dir * (fine ? 0.1 : 1) / 12), F_MIN, F_MAX) }, "frequency"),
      keyY: (dir, fine) => {
        const patch = yParam(bandY(b) + dir * (fine ? 0.1 : 0.5));
        if (patch)
          put2(patch, Object.keys(patch)[0]);
      },
      keyQ: q
    };
  });
}
var X = (fx) => r1(fx * 1e3);
var Y = (fy) => r1((1 - fy) * 1e3);
var line = (pts) => pts.length ? `M${pts.map(([x, y]) => `${X(x)} ${Y(y)}`).join("L")}` : "";
function paths(el2) {
  const rt = runtimeOf2(el2);
  const v = rt.view;
  const out = {
    grid: "",
    major: "",
    ref: "",
    fill: "",
    ghost: "",
    curve: "",
    stages: {},
    bands: [],
    labels: ""
  };
  const label = (axis, at2, text2) => `<span class="envelope-tick" data-axis="${axis}" style="--envelope-${axis}: ${Math.round(at2 * 1e4) / 1e4}">${esc3(text2)}</span>`;
  if (rt.kind === "adsr") {
    const p = rt.params;
    const gate2 = gateAt(p, v);
    for (const y of [0.25, 0.5, 0.75])
      out.grid += `M0 ${Y(y)}H1000`;
    const at2 = (t) => levelAt(p, t, gate2).value;
    const bounds = {};
    let t0 = 0;
    for (const s of STAGES) {
      const len = s === "delay" ? p.delay ?? 0 : s === "hold" ? p.hold ?? 0 : s === "sustain" ? v.sustainWidth : s === "release" ? p.release : p[s];
      bounds[s] = [t0, t0 + len];
      t0 += len;
    }
    const all = [];
    for (const s of STAGES) {
      const [a, b] = bounds[s];
      if (b - a <= 0) {
        out.stages[s] = "";
        continue;
      }
      const bent = s === "attack" || s === "decay" || s === "release";
      const n = bent ? 48 : 1;
      const pts2 = [];
      for (let i = 0; i <= n; i++) {
        const t = a + (b - a) * i / n;
        const value = i === n && s !== "release" ? at2(b - 1e-9) : s === "release" && i === n ? 0 : at2(t);
        pts2.push([t / v.T, value]);
      }
      out.stages[s] = line(pts2);
      all.push(...pts2);
    }
    out.curve = line(all);
    if (all.length)
      out.fill = `${line(all)}L${X(all[all.length - 1][0])} 1000L0 1000Z`;
    return out;
  }
  if (rt.kind === "dynamics") {
    const p = rt.params;
    const span = -v.floor;
    const fy2 = (db2) => (db2 - v.floor) / span;
    const step = span > 48 ? 12 : 6;
    for (let db2 = -step; db2 > v.floor; db2 -= step) {
      out.grid += `M${X(fy2(db2))} 0V1000M0 ${Y(fy2(db2))}H1000`;
      out.labels += label("x", fy2(db2), String(db2)) + label("y", fy2(db2), String(db2));
    }
    out.ref = `M0 1000L1000 0M${X(fy2(p.threshold))} 0V1000`;
    const pts2 = [];
    for (let i = 0; i <= 160; i++) {
      const x = v.floor + span * i / 160;
      pts2.push([fy2(x), clamp2(fy2(staticCurve(p, x) + p.makeup), -0.05, 1.05)]);
    }
    out.curve = line(pts2);
    out.fill = `${line(pts2)}L1000 1000L0 1000Z`;
    return out;
  }
  const R = v.range;
  const fy = (db2) => (clamp2(db2, -R * 1.2, R * 1.2) + R) / (2 * R);
  for (let dec = 10; dec <= 1e4; dec *= 10)
    for (let m = 1; m <= 9; m++) {
      const f = dec * m;
      if (f < F_MIN || f > F_MAX)
        continue;
      const path = `M${X(fxFreq(f))} 0V1000`;
      if (m === 1)
        out.major += path;
      else
        out.grid += path;
    }
  for (const f of [50, 100, 200, 500, 1e3, 2e3, 5e3, 1e4])
    out.labels += label("x", fxFreq(f), f >= 1e3 ? `${f / 1e3}k` : String(f));
  const dbStep = R >= 18 ? 6 : 3;
  for (let db2 = dbStep; db2 < R; db2 += dbStep)
    out.grid += `M0 ${Y(fy(db2))}H1000M0 ${Y(fy(-db2))}H1000`;
  for (let db2 = dbStep * 2; db2 < R; db2 += dbStep * 2)
    out.labels += label("y", fy(db2), `+${db2}`) + label("y", fy(-db2), `-${db2}`);
  out.ref = `M0 ${Y(fy(0))}H1000`;
  const at = frequencies();
  const bands = rt.params.bands;
  const xs = Array.from(at, fxFreq);
  const sum = (list) => {
    const total2 = new Float32Array(at.length);
    for (const b of list) {
      if (!b.on)
        continue;
      const db2 = bandDb(b, at);
      for (let i = 0; i < at.length; i++)
        total2[i] += db2[i];
    }
    return total2;
  };
  bands.forEach((b, i) => {
    const db2 = bandDb(b, at);
    out.bands.push({ d: line(xs.map((x, j) => [x, fy(db2[j])])), color: colorOf2(b.color, i), off: !b.on });
  });
  const total = sum(bands.map((b, i) => liveBand(rt, b, i)));
  const pts = xs.map((x, j) => [x, fy(total[j])]);
  out.curve = line(pts);
  out.fill = `${line(pts)}L1000 ${Y(fy(0))}L0 ${Y(fy(0))}Z`;
  if (rt.mod.size)
    out.ghost = line(xs.map((x, j) => [x, fy(sum(bands)[j])]));
  return out;
}
function draw2(el2) {
  const rt = runtimeOf2(el2);
  if (!rt.frozen)
    rt.view = viewOf(el2, rt.params, rt.kind);
  const d = paths(el2);
  const svg = dfDollar2(rt.svg);
  const put2 = (sel, value) => {
    const path = svg.find(sel).get(0);
    if (path && path.getAttribute("d") !== value)
      dfDollar2(path).attr("d", value || null);
  };
  put2(".envelope-grid", d.grid);
  put2(".envelope-grid-major", d.major);
  put2(".envelope-ref", d.ref);
  put2(".envelope-fill", d.fill);
  put2(".envelope-ghost", d.ghost);
  put2(".envelope-curve", d.curve);
  for (const s of STAGES)
    put2(`.envelope-stage[data-stage="${s}"]`, d.stages[s] ?? "");
  const bandPaths = svg.find(".envelope-band-curve").toArray();
  if (bandPaths.length !== d.bands.length) {
    for (const p of bandPaths)
      p.remove();
    const markup = d.bands.map(() => '<path class="envelope-band-curve"></path>').join("");
    if (markup) {
      const made = dfDollar2(`<svg>${markup}</svg>`).children().toArray();
      const ref = svg.find(".envelope-fill").get(0);
      for (const p of made)
        ref?.before(p);
    }
  }
  svg.find(".envelope-band-curve").toArray().forEach((p, i) => {
    const b = d.bands[i];
    if (p.getAttribute("d") !== b.d)
      dfDollar2(p).attr("d", b.d);
    p.style.setProperty("--envelope-band-color", b.color);
    dfDollar2(p).attr("data-off", b.off ? "" : null);
  });
  const labels = dfDollar2(rt.plot).find(".envelope-ticks");
  if (labels.html() !== d.labels)
    labels.html(d.labels);
  drawHandles(el2);
  drawPhases(el2);
  const text2 = summary(el2);
  if (dfDollar2(rt.desc).text() !== text2)
    dfDollar2(rt.desc).text(text2);
}
function drawHandles(el2) {
  const rt = runtimeOf2(el2);
  const box = dfDollar2(rt.plot).find(".envelope-handles");
  const readonly = el2.hasAttribute("data-readonly");
  const list = readonly ? [] : handlesOf(el2);
  const disabled = rt.status === "disabled";
  const have = new Map(box.children(".envelope-handle").toArray().map((h2) => [
    h2.getAttribute("data-handle") ?? "",
    h2
  ]));
  for (const [id, h2] of have)
    if (!list.some((x) => x.id === id))
      h2.remove();
  for (const h2 of list) {
    let node = have.get(h2.id);
    if (!node) {
      node = dfDollar2(`<span class="envelope-handle" role="slider" data-handle="${esc3(h2.id)}"></span>`).get(0);
      box.append(node);
    }
    const n = dfDollar2(node);
    const attrs = {
      tabindex: disabled ? "-1" : "0",
      "aria-label": h2.label,
      "aria-valuemin": String(h2.min),
      "aria-valuemax": String(h2.max),
      "aria-valuenow": String(tidy2(h2.now)),
      "aria-valuetext": h2.text,
      "aria-disabled": disabled ? "true" : null,
      "data-bend": h2.id.endsWith("Curve") ? "" : null,
      "data-off": h2.off ? "" : null,
      "data-active": rt.drag?.handle === h2.id || rt.status === "editing" && rt.editHandle === h2.id ? "" : null
    };
    for (const [k, val] of Object.entries(attrs))
      if (node.getAttribute(k) !== val)
        n.attr(k, val);
    node.style.setProperty("--envelope-x", String(Math.round(h2.x * 1e4) / 1e4));
    node.style.setProperty("--envelope-y", String(Math.round(h2.y * 1e4) / 1e4));
    if (h2.color)
      node.style.setProperty("--envelope-handle-color", h2.color);
  }
}
function drawPhases(el2) {
  const rt = runtimeOf2(el2);
  const strip = dfDollar2(rt.graph).find(".envelope-phases");
  if (!strip.length)
    return;
  if (rt.kind !== "adsr") {
    if (strip.html())
      strip.html("");
    return;
  }
  const p = rt.params;
  const v = rt.view;
  let t0 = 0;
  let markup = "";
  for (const s of STAGES) {
    const len = s === "delay" ? p.delay : s === "hold" ? p.hold : s === "sustain" ? v.sustainWidth : p[s];
    if (len === void 0)
      continue;
    const from = t0 / v.T;
    t0 += len;
    markup += `<span class="envelope-phase" data-phase="${s}" style="--envelope-from: ${Math.round(from * 1e4) / 1e4}; --envelope-to: ${Math.round(t0 / v.T * 1e4) / 1e4}" title="${STAGE_NAMES[s]}">${PHASE_MARKS[s]}</span>`;
  }
  if (strip.html() !== markup)
    strip.html(markup);
  showPhase(el2, rt.play?.phase ?? rt.live?.phase ?? "idle");
}
function showPhase(el2, phase2) {
  const rt = runtimeOf2(el2);
  const active2 = rt.status === "playing" && phase2 !== "idle" ? phase2 : null;
  if (rt.graph.getAttribute("data-phase") !== active2)
    dfDollar2(rt.graph).attr("data-phase", active2);
  for (const node of dfDollar2(rt.graph).find(".envelope-stage, .envelope-phase").toArray()) {
    const on = (node.getAttribute("data-stage") ?? node.getAttribute("data-phase")) === active2;
    if (node.hasAttribute("data-active") !== on)
      dfDollar2(node).attr("data-active", on ? "" : null);
  }
}
function showDot(el2, x, y = 0) {
  const rt = runtimeOf2(el2);
  const dot = dfDollar2(rt.plot).find(".envelope-dot").get(0);
  const head = dfDollar2(rt.plot).find(".envelope-playhead").get(0);
  for (const n of [dot, head]) {
    if (!n)
      continue;
    if (x === null) {
      if (!n.hidden)
        n.hidden = true;
      continue;
    }
    n.hidden = false;
    n.style.setProperty("--envelope-x", String(Math.round(clamp2(x, 0, 1) * 1e4) / 1e4));
    n.style.setProperty("--envelope-y", String(Math.round(clamp2(y, 0, 1) * 1e4) / 1e4));
  }
}
function boundOf(el2, sel) {
  const out = dfDollar2(el2).find(sel).toArray();
  if (el2.id)
    for (const bound of dfDollar2(`[data-envelope-for="${CSS.escape(el2.id)}"]`).toArray()) {
      if (bound.matches(sel))
        out.push(bound);
      out.push(...dfDollar2(bound).find(sel).toArray());
    }
  return out;
}
function ownerOf(node) {
  const forId = node.closest("[data-envelope-for]")?.getAttribute("data-envelope-for");
  const el2 = forId ? dfDollar2(`#${CSS.escape(forId)}`).get(0) : node.closest(".envelope");
  return el2?._envelope ? el2 : void 0;
}
function paramValue(rt, name) {
  if (rt.kind !== "filter")
    return rt.params[name];
  const [band, key] = name.split(".");
  const bands = rt.params.bands;
  const b = bands.find((x, i) => keyOf(x, i) === band);
  return b ? b[key] : void 0;
}
function paramPatch(rt, name, value) {
  if (rt.kind !== "filter")
    return name in rt.params || name === "delay" || name === "hold" ? { [name]: value } : null;
  const [band, key] = name.split(".");
  const bands = rt.params.bands;
  const i = bands.findIndex((x, j) => keyOf(x, j) === band);
  if (i < 0 || !key)
    return null;
  return { bands: bands.map((b, j) => j === i ? { ...b, [key]: value } : b) };
}
var fieldValue = (field) => field instanceof HTMLInputElement && field.type === "checkbox" ? field.checked : field.tagName === "SELECT" && Number.isNaN(Number(field.value)) ? field.value : Number(field.value);
var fieldOf = (ctl) => ctl.matches("input, select") ? ctl : dfDollar2(ctl).find("input, select").get(0) ?? null;
function syncControls(el2, except) {
  const rt = runtimeOf2(el2);
  rt.writing = true;
  try {
    for (const ctl of boundOf(el2, "[data-envelope-param]")) {
      if (ctl === except || except && ctl.contains(except))
        continue;
      const value = paramValue(rt, ctl.getAttribute("data-envelope-param") ?? "");
      if (value === void 0)
        continue;
      const field = fieldOf(ctl);
      if (!field)
        continue;
      if (field instanceof HTMLInputElement && field.type === "checkbox") {
        if (field.checked !== !!value) {
          field.checked = !!value;
          field.dispatchEvent(new Event("input", { bubbles: true }));
        }
        continue;
      }
      if (field.value === String(value))
        continue;
      const knob2 = ctl.closest(".knob");
      if (knob2 && df$2.knob)
        df$2.knob.value(knob2, Number(value));
      else {
        field.value = String(value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
  } finally {
    rt.writing = false;
  }
}
function writeOutputs(el2) {
  const rt = runtimeOf2(el2);
  const locale = textLocale3(el2);
  for (const out of boundOf(el2, "[data-envelope-output]")) {
    const what = out.getAttribute("data-envelope-output");
    let text2 = "";
    if (what === "phase")
      text2 = STAGE_NAMES[rt.play?.phase ?? rt.live?.phase ?? ""] ?? (rt.status === "playing" ? "" : "");
    else if (what === "reduction")
      text2 = rt.live ? dbText(locale, -rt.live.gr) : dbText(locale, 0);
    else if (what === "value")
      text2 = rt.kind === "adsr" ? pctText(locale, rt.play?.value ?? 0) : rt.live?.input != null ? dbText(locale, rt.live.input - rt.live.gr + rt.params.makeup) : "";
    if (dfDollar2(out).text() !== text2)
      dfDollar2(out).text(text2);
  }
  for (const btn of boundOf(el2, '[data-envelope-action="gate"]')) {
    const on = String(!!rt.play && rt.play.gateOff === null);
    if (btn.getAttribute("aria-pressed") !== on)
      dfDollar2(btn).attr("aria-pressed", on);
  }
}
var sourceText = (json, authored) => json === authored.json ? authored.text : json;
function set(el2, patch, handle, committed = !runtimeOf2(el2).drag, from = null) {
  const rt = runtimeOf2(el2);
  const next = paramsOf(rt.kind, { ...rt.params, ...patch }, rt.params);
  const changed = JSON.stringify(next) !== JSON.stringify(rt.params);
  rt.params = next;
  if (changed) {
    draw2(el2);
    syncControls(el2, from);
    for (const c of rt.chains)
      tune(el2, c);
  }
  if (committed)
    writeSource(el2);
  if (!changed && !committed)
    return;
  el2.dispatchEvent(new CustomEvent("envelope-change", {
    bubbles: true,
    detail: { params: clone(rt.params), handle, committed }
  }));
}
function writeSource(el2) {
  const rt = runtimeOf2(el2);
  const script = dfDollar2(el2).children("script.envelope-source");
  if (!script.length)
    return;
  const text2 = sourceText(JSON.stringify(rt.params), rt.authored);
  if (script.text() !== text2)
    script.text(text2);
}
function tick(el2) {
  const rt = runtimeOf2(el2);
  rt.frame = 0;
  const play = rt.play;
  if (!play || !el2.isConnected)
    return;
  const p = rt.params;
  const t = (performance.now() - play.start) / 1e3;
  if (play.gateLen !== null && play.gateOff === null && t >= play.gateLen)
    play.gateOff = play.gateLen;
  const { value, phase: phase2 } = levelAt(p, t, play.gateOff, play.v0);
  play.value = value;
  if (phase2 === "idle") {
    finish(el2);
    return;
  }
  const v = rt.view;
  const s0 = sustainStart(p);
  const x = play.gateOff !== null ? gateAt(p, v) + (t - play.gateOff) : t < s0 ? t : s0 + Math.min(t - s0, v.sustainWidth);
  showDot(el2, x / v.T, value);
  if (phase2 !== play.phase) {
    play.phase = phase2;
    showPhase(el2, phase2);
    told(el2, "envelope-phase", { value, phase: phase2, time: t });
  }
  writeOutputs(el2);
  told(el2, "envelope-value", { value, phase: phase2, time: t });
  rt.frame = requestAnimationFrame(() => tick(el2));
}
function told(el2, type, detail) {
  if (type === "envelope-phase")
    el2.dispatchEvent(new CustomEvent("envelope-phase", { bubbles: true, detail }));
  else
    el2.dispatchEvent(new CustomEvent("envelope-value", { bubbles: true, detail }));
}
function noteOn(el2, gate2) {
  const rt = runtimeOf2(el2);
  if (rt.kind !== "adsr" || rt.status === "disabled")
    return;
  const v0 = rt.play?.value ?? 0;
  rt.play = { start: performance.now(), gateOff: null, gateLen: gate2, v0, phase: "", value: v0 };
  if (rt.status !== "playing") {
    rt.status = "playing";
    dfDollar2(el2).attr("data-state-name", "playing");
  }
  if (!rt.frame)
    rt.frame = requestAnimationFrame(() => tick(el2));
  writeOutputs(el2);
}
function noteOff(el2) {
  const rt = runtimeOf2(el2);
  const play = rt.play;
  if (!play || play.gateOff !== null)
    return;
  play.gateOff = (performance.now() - play.start) / 1e3;
  writeOutputs(el2);
}
function finish(el2) {
  const rt = runtimeOf2(el2);
  if (rt.frame)
    cancelAnimationFrame(rt.frame);
  rt.frame = 0;
  const had = !!rt.play || !!rt.live || rt.mod.size > 0;
  rt.play = null;
  rt.live = null;
  dfDollar2(rt.graph).find(".envelope-meter").get(0)?.style.removeProperty("--envelope-reduction");
  if (rt.mod.size) {
    rt.mod.clear();
    draw2(el2);
    for (const c of rt.chains)
      tune(el2, c);
  }
  showDot(el2, null);
  if (rt.status === "playing") {
    rt.status = "default";
    dfDollar2(el2).attr("data-state-name", "default");
  }
  showPhase(el2, "idle");
  writeOutputs(el2);
  if (had)
    told(el2, "envelope-phase", { value: 0, phase: "idle", time: 0 });
}
function feed(el2, db2, time, reduction) {
  const rt = runtimeOf2(el2);
  const p = rt.params;
  const x = clamp2(db2, -120, 24);
  const target = Math.max(0, x - staticCurve(p, x));
  const live2 = rt.live ?? { gr: 0, input: null, at: time, phase: "idle", quiet: 0 };
  const before2 = live2.gr;
  if (reduction !== void 0)
    live2.gr = Math.max(0, reduction);
  else {
    const dt = Math.max(0, time - live2.at);
    const tau = target > live2.gr ? p.attack : p.release;
    live2.gr = target + (live2.gr - target) * (tau > 0 ? Math.exp(-dt / tau) : 0);
  }
  live2.input = x;
  live2.at = time;
  const phase2 = live2.gr > before2 + 1e-3 ? "attack" : live2.gr < before2 - 1e-3 ? "release" : live2.gr < 0.05 ? "idle" : live2.phase === "idle" ? "attack" : live2.phase;
  rt.live = live2;
  if (rt.status !== "playing" && rt.status !== "disabled") {
    rt.status = "playing";
    dfDollar2(el2).attr("data-state-name", "playing");
  }
  const v = rt.view;
  const output = x - live2.gr + p.makeup;
  showDot(el2, (x - v.floor) / -v.floor, (output - v.floor) / -v.floor);
  const meter = dfDollar2(rt.graph).find(".envelope-meter").get(0);
  meter?.style.setProperty("--envelope-reduction", String(Math.round(clamp2(live2.gr / 24, 0, 1) * 1e4) / 1e4));
  if (phase2 !== live2.phase) {
    live2.phase = phase2;
    showPhase(el2, phase2);
    told(el2, "envelope-phase", { value: live2.gr, phase: phase2, time, input: x, output });
  }
  writeOutputs(el2);
  told(el2, "envelope-value", { value: live2.gr, phase: phase2, time, input: x, output });
  return live2.gr;
}
function tune(el2, c) {
  const rt = runtimeOf2(el2);
  if (rt.kind === "dynamics") {
    const p = rt.params;
    if (!c.comp || !c.makeup)
      return;
    c.comp.threshold.value = p.threshold;
    c.comp.ratio.value = Math.min(20, p.ratio);
    c.comp.knee.value = Math.min(40, p.knee);
    c.comp.attack.value = p.attack;
    c.comp.release.value = Math.min(1, p.release);
    c.makeup.gain.value = 10 ** (p.makeup / 20);
    return;
  }
  const bands = rt.params.bands.map((b, i) => liveBand(rt, b, i)).filter((b) => b.on);
  const shapeKey = bands.map((b) => `${b.type}/${stages(b)}`).join(",");
  if (shapeKey !== c.shape) {
    c.input.disconnect();
    for (const n of c.nodes)
      n.disconnect();
    c.nodes = [];
    for (const b of bands)
      for (let i = 0; i < stages(b); i++) {
        const f = c.ctx.createBiquadFilter();
        f.type = b.type;
        c.nodes.push(f);
      }
    let prev = c.input;
    for (const n of c.nodes) {
      prev.connect(n);
      prev = n;
    }
    prev.connect(c.output);
    c.shape = shapeKey;
  }
  let k = 0;
  for (const b of bands)
    for (let i = 0; i < stages(b); i++) {
      const f = c.nodes[k++];
      f.frequency.value = b.frequency;
      f.Q.value = b.Q;
      f.gain.value = b.gain;
    }
}
function follow(el2, c) {
  c.frame = 0;
  const rt = runtimeOf2(el2);
  if (!c.analyser || !c.comp || !rt.chains.includes(c) || !el2.isConnected)
    return;
  if (c.ctx instanceof AudioContext && c.ctx.state === "running") {
    const data = new Float32Array(c.analyser.fftSize);
    c.analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (const s of data)
      peak = Math.max(peak, Math.abs(s));
    const db2 = peak > 0 ? 20 * Math.log10(peak) : -120;
    if (db2 > rt.view.floor)
      feed(el2, db2, c.ctx.currentTime, -c.comp.reduction);
    else if (rt.live && c.ctx.currentTime - rt.live.at > 0.3)
      finish(el2);
  }
  c.frame = requestAnimationFrame(() => follow(el2, c));
}
function applyMarkup2(el2, stateName, config = {}) {
  const disabled = stateName === "disabled" ? "true" : null;
  if (el2.getAttribute("aria-disabled") !== disabled)
    dfDollar2(el2).attr("aria-disabled", disabled);
  const script = dfDollar2(el2).children("script.envelope-source");
  if (!config.params || !script.length)
    return;
  const rt = el2._envelope;
  const kind = kindOf(el2);
  let authoredRaw = null;
  const authoredText = rt?.authored.text ?? script.text();
  try {
    authoredRaw = JSON.parse(authoredText || "null");
  } catch {
    authoredRaw = null;
  }
  const authored = paramsOf(kind, authoredRaw);
  const json = JSON.stringify(paramsOf(kind, config.params, rt?.params ?? authored));
  const text2 = sourceText(json, { text: authoredText, json: JSON.stringify(authored) });
  if (script.text() !== text2)
    script.text(text2);
}
function triggerStateChange2(el2, stateName, incoming) {
  const rt = runtimeOf2(el2);
  if (!rt) {
    applyMarkup2(el2, stateName, incoming);
    return;
  }
  const was = rt.status;
  if (incoming.params)
    set(el2, incoming.params, null, true);
  applyMarkup2(el2, stateName, { params: rt.params });
  if (stateName !== "editing" && rt.drag)
    endDrag2(el2, false, false);
  rt.status = stateName;
  rt.editHandle = stateName === "editing" ? incoming.handle ?? rt.drag?.handle ?? rt.editHandle : null;
  if (stateName === "playing") {
    if (was !== "playing" && rt.kind === "adsr")
      noteOn(el2, incoming.gate !== void 0 && Number.isFinite(Number(incoming.gate)) ? Math.max(0, Number(incoming.gate)) : null);
  } else if (was === "playing")
    finish(el2);
  rt.status = stateName;
  draw2(el2);
  writeOutputs(el2);
}
var envelopeApi = componentState3({
  component: "envelope",
  states: envelopeStates,
  // the config is the parameters: a state change keeps them unless it names others
  mergeConfig: true,
  apply: (el2, state2, _previous, incoming) => triggerStateChange2(el2, state2.name, incoming),
  // a drag, a bound control and the end of a release change it without setState
  read: (el2, state2) => {
    const rt = runtimeOf2(el2);
    if (!rt)
      return state2;
    const c = state2.config;
    const params = rt.params;
    const handle = rt.status === "editing" ? rt.drag?.handle ?? rt.editHandle ?? void 0 : void 0;
    if (rt.status === state2.name && JSON.stringify(c.params) === JSON.stringify(params) && c.handle === handle && c.gate === void 0)
      return state2;
    const config = { params: clone(params) };
    if (handle)
      config.handle = handle;
    return { name: rt.status, config };
  },
  markup: (el2, state2) => applyMarkup2(el2, state2.name, state2.config),
  events: ["envelope-change", "envelope-phase"]
});
df$2.envelopeApi = envelopeApi;
df$2.envelopeStates = envelopeStates;
function onPointerDown2(el2, e) {
  const rt = runtimeOf2(el2);
  const node = e.target.closest?.(".envelope-handle");
  if (!rt || !node || rt.status === "disabled" || e.button !== 0)
    return;
  e.preventDefault();
  node.focus({ preventScroll: true, focusVisible: false });
  const id = node.getAttribute("data-handle") ?? "";
  rt.pressed = { id, at: performance.now() };
  if (e.ctrlKey || e.metaKey) {
    resetHandle(el2, id);
    return;
  }
  const h2 = handlesOf(el2).find((x) => x.id === id);
  if (!h2)
    return;
  rt.frozen = true;
  rt.drag = {
    id: e.pointerId,
    handle: id,
    x: e.clientX,
    y: e.clientY,
    fx: h2.x,
    fy: h2.y,
    start: JSON.stringify(rt.params)
  };
  try {
    rt.plot.setPointerCapture(e.pointerId);
  } catch {
  }
  if (rt.status !== "playing")
    el2.api?.setState("editing", { handle: id });
  else
    drawHandles(el2);
}
function onPointerMove2(el2, e) {
  const rt = runtimeOf2(el2);
  const d = rt?.drag;
  if (!d || e.pointerId !== d.id)
    return;
  const box = rt.plot.getBoundingClientRect();
  const f = e.shiftKey ? 0.1 : 1;
  d.fx += (e.clientX - d.x) / Math.max(1, box.width) * f;
  d.fy -= (e.clientY - d.y) / Math.max(1, box.height) * f;
  d.x = e.clientX;
  d.y = e.clientY;
  const h2 = handlesOf(el2).find((x) => x.id === d.handle);
  h2?.setX?.(Math.max(0, d.fx));
  handlesOf(el2).find((x) => x.id === d.handle)?.setY?.(clamp2(d.fy, 0, 1));
}
function endDrag2(el2, cancel, rest = true) {
  const rt = runtimeOf2(el2);
  const d = rt.drag;
  if (!d)
    return;
  rt.drag = null;
  try {
    if (rt.plot.hasPointerCapture(d.id))
      rt.plot.releasePointerCapture(d.id);
  } catch {
  }
  rt.frozen = false;
  if (cancel)
    set(el2, JSON.parse(d.start), d.handle, true);
  else
    set(el2, {}, d.handle, true);
  draw2(el2);
  if (rest && rt.status === "editing")
    el2.api?.setState("default");
}
function resetHandle(el2, id) {
  const rt = runtimeOf2(el2);
  let authored;
  try {
    authored = paramsOf(rt.kind, JSON.parse(rt.authored.text || "null"));
  } catch {
    authored = paramsOf(rt.kind, null);
  }
  if (rt.kind === "filter") {
    const bands = rt.params.bands;
    const i = bands.findIndex((b, j) => keyOf(b, j) === id);
    const was = authored.bands.find((b, j) => keyOf(b, j) === id);
    if (i >= 0 && was)
      set(el2, { bands: bands.map((b, j) => j === i ? was : b) }, id, true);
    return;
  }
  const a = authored;
  const keys2 = { decay: ["decay", "sustain"], threshold: ["threshold", "knee"] };
  const patch = {};
  for (const k of keys2[id] ?? [id])
    if (a[k] !== void 0)
      patch[k] = a[k];
  set(el2, patch, id, true);
}
function onKey2(el2, e) {
  const rt = runtimeOf2(el2);
  const node = e.target.closest?.(".envelope-handle");
  if (!rt || !node || rt.status === "disabled" || e.altKey || e.ctrlKey || e.metaKey)
    return;
  if (e.key === "Escape") {
    if (!rt.drag)
      return;
    e.preventDefault();
    endDrag2(el2, true);
    return;
  }
  const id = node.getAttribute("data-handle") ?? "";
  const h2 = handlesOf(el2).find((x) => x.id === id);
  if (!h2)
    return;
  const fine = e.shiftKey;
  const run = {
    ArrowRight: h2.keyX && (() => h2.keyX(1, fine)),
    ArrowLeft: h2.keyX && (() => h2.keyX(-1, fine)),
    ArrowUp: h2.keyY && (() => h2.keyY(1, fine)),
    ArrowDown: h2.keyY && (() => h2.keyY(-1, fine)),
    PageUp: h2.keyQ && (() => h2.keyQ(1, fine)),
    PageDown: h2.keyQ && (() => h2.keyQ(-1, fine)),
    Delete: () => resetHandle(el2, id),
    Backspace: () => resetHandle(el2, id)
  };
  const fn = run[e.key];
  if (!fn)
    return;
  e.preventDefault();
  fn();
}
var GRAPH = `<div class="envelope-graph"><div class="envelope-plot"><svg class="envelope-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="envelope-grid"></path><path class="envelope-grid-major"></path><path class="envelope-ref"></path><path class="envelope-fill"></path><path class="envelope-ghost"></path><path class="envelope-curve"></path>${STAGES.map((s) => `<path class="envelope-stage" data-stage="${s}"></path>`).join("")}</svg><div class="envelope-ticks" aria-hidden="true"></div><span class="envelope-playhead" hidden></span><span class="envelope-dot" hidden></span><div class="envelope-handles"></div></div><span class="envelope-meter" aria-hidden="true"></span><div class="envelope-phases" aria-hidden="true"></div></div>`;
function init2() {
  dfDollar2(".envelope:not([data-init])").toArray().forEach((el2) => {
    el2.dataset.init = "";
    const kind = kindOf(el2);
    const script = dfDollar2(el2).children("script.envelope-source");
    const text2 = script.length ? script.text() : "";
    let raw = null;
    try {
      raw = JSON.parse(text2 || "null");
    } catch {
      raw = null;
    }
    const params = paramsOf(kind, raw);
    const graph = dfDollar2(GRAPH).get(0);
    if (script.length)
      script.after(graph);
    else
      dfDollar2(el2).prepend(graph);
    const desc = dfDollar2(`<span class="envelope-desc" id="envelope-desc-${++described}" hidden></span>`).get(0);
    dfDollar2(graph).after(desc);
    if (!el2.hasAttribute("role"))
      dfDollar2(el2).attr("role", "group");
    const by = (el2.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    dfDollar2(el2).attr("aria-describedby", [...by, desc.id].join(" "));
    const rt = {
      kind,
      params,
      authored: { text: text2, json: JSON.stringify(params) },
      status: el2.getAttribute("aria-disabled") === "true" ? "disabled" : "default",
      graph,
      plot: dfDollar2(graph).find(".envelope-plot").get(0),
      svg: dfDollar2(graph).find("svg").get(0),
      view: viewOf(el2, params, kind),
      frozen: false,
      drag: null,
      play: null,
      live: null,
      mod: /* @__PURE__ */ new Map(),
      chains: [],
      frame: 0,
      writing: false,
      desc,
      editHandle: null,
      pressed: null
    };
    el2._envelope = rt;
    draw2(el2);
    syncControls(el2);
    writeOutputs(el2);
    bindComponent3(el2, envelopeApi, { name: rt.status, config: { params: clone(params) } });
    dfDollar2(rt.plot).on("pointerdown", (e) => onPointerDown2(el2, e));
    dfDollar2(rt.plot).on("pointermove", (e) => onPointerMove2(el2, e));
    dfDollar2(rt.plot).on("pointerup", () => endDrag2(el2, false));
    dfDollar2(rt.plot).on("pointercancel", () => endDrag2(el2, false));
    dfDollar2(rt.plot).on("lostpointercapture", () => endDrag2(el2, false));
    dfDollar2(rt.plot).on("dblclick", (e) => {
      const node = e.target.closest?.(".envelope-handle");
      const id = node?.getAttribute("data-handle") ?? (rt.pressed && performance.now() - rt.pressed.at < 800 ? rt.pressed.id : null);
      if (id && rt.status !== "disabled")
        resetHandle(el2, id);
    });
    dfDollar2(rt.plot).on("keydown", (e) => onKey2(el2, e));
    dfDollar2(rt.plot).on("wheel", (e) => {
      const node = e.target.closest?.(".envelope-handle");
      if (!node || rt.status === "disabled" || rt.kind !== "filter")
        return;
      const h2 = handlesOf(el2).find((x) => x.id === node.getAttribute("data-handle"));
      if (!h2?.keyQ)
        return;
      e.preventDefault();
      h2.keyQ(e.deltaY < 0 ? 1 : -1, e.shiftKey);
    });
    new MutationObserver(() => draw2(el2)).observe(el2, {
      attributes: true,
      attributeFilter: ["data-range", "data-length", "data-readonly", "lang"]
    });
  });
}
if (!document.__envelopeInit) {
  document.__envelopeInit = true;
  document.addEventListener("input", (e) => {
    const node = e.target;
    const ctl = node.closest?.("[data-envelope-param]");
    if (!ctl)
      return;
    const el2 = ownerOf(ctl);
    const rt = el2 && runtimeOf2(el2);
    if (!el2 || !rt || rt.writing || rt.status === "disabled")
      return;
    const field = fieldOf(ctl);
    if (!field)
      return;
    const name = ctl.getAttribute("data-envelope-param") ?? "";
    const patch = paramPatch(rt, name, fieldValue(field));
    if (patch)
      set(el2, patch, name, true, ctl);
  });
  const action = (e) => {
    const btn = e.target.closest?.("[data-envelope-action]");
    const el2 = btn && ownerOf(btn);
    return btn && el2 ? { el: el2, btn, name: btn.getAttribute("data-envelope-action") ?? "" } : null;
  };
  document.addEventListener("pointerdown", (e) => {
    const a = action(e);
    if (!a || a.name !== "gate" || e.button !== 0)
      return;
    e.preventDefault();
    a.btn.focus?.({ preventScroll: true, focusVisible: false });
    noteOn(a.el, null);
    const up = () => {
      noteOff(a.el);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });
  document.addEventListener("keydown", (e) => {
    const a = action(e);
    if (!a || a.name !== "gate" || e.key !== " " && e.key !== "Enter")
      return;
    e.preventDefault();
    if (!e.repeat)
      noteOn(a.el, null);
  });
  document.addEventListener("keyup", (e) => {
    const a = action(e);
    if (!a || a.name !== "gate" || e.key !== " " && e.key !== "Enter")
      return;
    e.preventDefault();
    noteOff(a.el);
  });
  document.addEventListener("reset", (e) => {
    const form = e.target;
    setTimeout(() => {
      const reads = dfDollar2(form).find("[data-envelope-param]").toArray().map((ctl) => {
        const field = fieldOf(ctl);
        return {
          el: ownerOf(ctl),
          name: ctl.getAttribute("data-envelope-param") ?? "",
          value: field && fieldValue(field)
        };
      });
      for (const { el: el2, name, value } of reads) {
        if (!el2 || value === null)
          continue;
        const patch = paramPatch(runtimeOf2(el2), name, value);
        if (patch)
          set(el2, patch, name, true);
      }
    });
  });
  document.addEventListener("click", (e) => {
    const a = action(e);
    if (!a)
      return;
    const rt = runtimeOf2(a.el);
    if (a.name === "trigger") {
      const gate2 = num3(a.btn.getAttribute("data-value"), NaN);
      noteOn(a.el, Number.isFinite(gate2) ? gate2 : sustainStart(rt.params) + 0.25);
    } else if (a.name === "stop")
      finish(a.el);
    else if (a.name === "reset")
      set(a.el, JSON.parse(rt.authored.json), null, true);
  });
}
var resolve2 = (target) => {
  const el2 = typeof target === "string" ? dfDollar2(target).get(0) : target;
  const env = el2?.closest?.(".envelope");
  return env?._envelope ? env : void 0;
};
df$2.envelope = {
  /**
   * The parameters, or change some of them (the others stay; each on its range).
   * @param target - the .envelope element or a selector of it
   * @param params - the parameters to change; leave it out to read
   * @returns a copy of the parameters now; null for an unknown element
   */
  params: (target, params) => {
    const el2 = resolve2(target);
    if (!el2)
      return null;
    if (params)
      set(el2, params, null, true);
    return clone(runtimeOf2(el2).params);
  },
  /**
   * Open an ADSR's gate: the attack starts from the level it is at, the sustain holds until noteOff().
   * @param target - the .envelope element or a selector of it
   */
  noteOn: (target) => {
    const el2 = resolve2(target);
    if (el2)
      noteOn(el2, null);
  },
  /**
   * Close the gate: the release runs from the level it is at, then playback ends.
   * @param target - the .envelope element or a selector of it
   */
  noteOff: (target) => {
    const el2 = resolve2(target);
    if (el2)
      noteOff(el2);
  },
  /**
   * Play an ADSR with a gate of a length.
   * @param target - the .envelope element or a selector of it
   * @param gate - the gate's length in seconds; default until the sustain is reached and a quarter second more
   */
  trigger: (target, gate2) => {
    const el2 = resolve2(target);
    if (!el2)
      return;
    const p = runtimeOf2(el2).params;
    noteOn(el2, gate2 !== void 0 && Number.isFinite(gate2) ? Math.max(0, gate2) : sustainStart(p) + 0.25);
  },
  /**
   * Stop playback now - no release; a compressor's level and a filter's modulation are cleared too.
   * @param target - the .envelope element or a selector of it
   */
  stop: (target) => {
    const el2 = resolve2(target);
    if (el2)
      finish(el2);
  },
  /**
   * An ADSR's level and phase at a time - what playback shows and schedule() writes.
   * @param target - the .envelope element or a selector of it
   * @param time - seconds after the gate opened
   * @param gate - the gate's length in seconds; leave it out for a gate still open
   * @returns the level (0 to 1) and the phase (delay, attack, hold, decay, sustain, release or idle)
   */
  valueAt: (target, time, gate2) => {
    const el2 = resolve2(target);
    if (!el2 || runtimeOf2(el2).kind !== "adsr")
      return { value: 0, phase: "idle" };
    return levelAt(runtimeOf2(el2).params, time, gate2 ?? null);
  },
  /**
   * Write an ADSR into a Web Audio parameter: the attack, decay and sustain from the start, the release after the
   * gate - sampled curves (setValueCurveAtTime), so the bends are kept.
   * @param target - the .envelope element or a selector of it
   * @param param - the AudioParam to drive (a GainNode's gain, a filter's frequency)
   * @param options - when the gate opens and how long it stays, and the parameter's range
   * @returns the context time the release ends
   */
  schedule: (target, param, options = {}) => {
    const el2 = resolve2(target);
    if (!el2 || runtimeOf2(el2).kind !== "adsr" || !param)
      return NaN;
    const p = runtimeOf2(el2).params;
    const start = num3(options.start, 0);
    const gate2 = Math.max(0, num3(options.gate, sustainStart(p) + 0.25));
    const min = num3(options.min, 0);
    const max = num3(options.max, 1);
    const map = (v) => options.scale === "exponential" && min > 0 && max > 0 ? min * (max / min) ** v : min + (max - min) * v;
    const write = (from, length) => {
      if (length <= 0)
        return;
      const n = Math.max(2, Math.ceil(length * 200));
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++)
        curve[i] = map(levelAt(p, from + length * i / (n - 1), gate2).value);
      param.setValueCurveAtTime(curve, start + from, length);
    };
    param.cancelScheduledValues(start);
    param.setValueAtTime(map(0), start);
    write(0, gate2);
    write(gate2, p.release);
    param.setValueAtTime(map(0), start + gate2 + p.release);
    return start + gate2 + p.release;
  },
  /**
   * A compressor gets a level: its reduction follows at the attack and release times, the curve shows the level in
   * and out and the meter the reduction. null ends it.
   * @param target - the .envelope element or a selector of it
   * @param level - the level going in, in dB; null: no more levels (back to default)
   * @param time - the level's time in seconds; default now - give it for levels that are not live
   * @returns the gain reduction in dB (0 or more)
   */
  input: (target, level, time) => {
    const el2 = resolve2(target);
    if (!el2 || runtimeOf2(el2).kind !== "dynamics")
      return 0;
    if (level === null || !Number.isFinite(Number(level))) {
      finish(el2);
      return 0;
    }
    if (runtimeOf2(el2).status === "disabled")
      return 0;
    return feed(el2, Number(level), time !== void 0 && Number.isFinite(time) ? time : performance.now() / 1e3);
  },
  /**
   * A compressor's curve: the level coming out for a level going in (the makeup included, no attack or release).
   * @param target - the .envelope element or a selector of it
   * @param level - the level going in, in dB
   * @returns the level coming out, in dB; NaN for an element that is no compressor
   */
  transfer: (target, level) => {
    const el2 = resolve2(target);
    if (!el2 || runtimeOf2(el2).kind !== "dynamics")
      return NaN;
    const p = runtimeOf2(el2).params;
    return staticCurve(p, level) + p.makeup;
  },
  /**
   * A filter's live values - the curve shows them over the authored one (dashed) while any is set, the chains
   * follow. Values are absolute: { cutoff: { frequency: 2400 } }.
   * @param target - the .envelope element or a selector of it
   * @param values - by band (id or number from 1): its frequency, gain or Q now, null for none; null: none at all
   */
  modulate: (target, values) => {
    const el2 = resolve2(target);
    if (!el2)
      return;
    const rt = runtimeOf2(el2);
    if (rt.kind !== "filter" || rt.status === "disabled")
      return;
    if (values === null)
      rt.mod.clear();
    else
      for (const [key, v] of Object.entries(values ?? {})) {
        if (!v)
          rt.mod.delete(key);
        else {
          const m = {};
          for (const k of ["frequency", "gain", "Q"])
            if (Number.isFinite(Number(v[k])))
              m[k] = Number(v[k]);
          rt.mod.set(key, m);
        }
      }
    if (!rt.mod.size) {
      draw2(el2);
      for (const c of rt.chains)
        tune(el2, c);
      finish(el2);
      return;
    }
    if (rt.status !== "playing") {
      rt.status = "playing";
      dfDollar2(el2).attr("data-state-name", "playing");
    }
    draw2(el2);
    for (const c of rt.chains)
      tune(el2, c);
  },
  /**
   * A filter's response - the curve drawn, with its live values.
   * @param target - the .envelope element or a selector of it
   * @param frequencies - the frequencies in Hz
   * @returns the level in dB at each frequency (the bands that are on, added)
   */
  response: (target, frequencies2) => {
    const el2 = resolve2(target);
    if (!el2 || runtimeOf2(el2).kind !== "filter")
      return [];
    const rt = runtimeOf2(el2);
    const at = Float32Array.from(frequencies2 ?? []);
    const total = Array.from({ length: at.length }, () => 0);
    rt.params.bands.forEach((b, i) => {
      const live2 = liveBand(rt, b, i);
      if (!live2.on)
        return;
      const db2 = bandDb(live2, at);
      for (let j = 0; j < at.length; j++)
        total[j] += db2[j];
    });
    return total.map((v) => Math.round(v * 1e3) / 1e3);
  },
  /**
   * Web Audio nodes that follow the curve: a filter's BiquadFilterNodes in a row (each band, a cut as many times as
   * its slope says), or a compressor's DynamicsCompressorNode and makeup gain - whose input level and live reduction
   * the curve then shows while the context runs. The node's ratio stops at 20, its knee at 40 dB and its release at
   * 1 s, and its knee is the browser's.
   * @param target - the .envelope element or a selector of it
   * @param context - the AudioContext (or OfflineAudioContext) to make the nodes in
   * @returns the chain's input and output, the compressor, and disconnect(); null for an ADSR or an unknown element
   */
  connect: (target, context) => {
    const el2 = resolve2(target);
    if (!el2 || !context)
      return null;
    const rt = runtimeOf2(el2);
    if (rt.kind === "adsr")
      return null;
    const c = {
      ctx: context,
      input: context.createGain(),
      output: context.createGain(),
      nodes: [],
      shape: "",
      comp: null,
      analyser: null,
      makeup: null,
      frame: 0
    };
    if (rt.kind === "dynamics") {
      c.analyser = context.createAnalyser();
      c.analyser.fftSize = 1024;
      c.comp = context.createDynamicsCompressor();
      c.makeup = context.createGain();
      c.input.connect(c.analyser);
      c.analyser.connect(c.comp);
      c.comp.connect(c.makeup);
      c.makeup.connect(c.output);
      c.nodes = [c.analyser, c.comp, c.makeup];
    }
    rt.chains.push(c);
    tune(el2, c);
    if (c.comp)
      c.frame = requestAnimationFrame(() => follow(el2, c));
    return {
      input: c.input,
      output: c.output,
      compressor: c.comp,
      disconnect: () => {
        rt.chains = rt.chains.filter((x) => x !== c);
        if (c.frame)
          cancelAnimationFrame(c.frame);
        c.input.disconnect();
        for (const n of c.nodes)
          n.disconnect();
        c.output.disconnect();
      }
    };
  }
};
init2();
new MutationObserver(init2).observe(document, { childList: true, subtree: true });

// node_modules/defuss-morph/dist/index.mjs
var dist_exports = {};
__export(dist_exports, {
  CAPTURE_ONLY_EVENTS: () => CAPTURE_ONLY_EVENTS2,
  CLASS_ATTRIBUTE_NAME: () => CLASS_ATTRIBUTE_NAME2,
  COMMENT_TYPE: () => COMMENT_TYPE2,
  DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE: () => DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE2,
  DEFAULT_TRANSITION_CONFIG: () => DEFAULT_TRANSITION_CONFIG2,
  FROM_DOM_MARKER: () => FROM_DOM_MARKER2,
  Fragment: () => Fragment,
  REF_ATTRIBUTE_NAME: () => REF_ATTRIBUTE_NAME2,
  Reactive: () => Reactive,
  XLINK_ATTRIBUTE_NAME: () => XLINK_ATTRIBUTE_NAME2,
  XMLNS_ATTRIBUTE_NAME: () => XMLNS_ATTRIBUTE_NAME2,
  applyStyles: () => applyStyles2,
  areDomNodesEqual: () => areDomNodesEqual2,
  clearDelegatedEvents: () => clearDelegatedEvents2,
  clearDelegatedEventsDeep: () => clearDelegatedEventsDeep2,
  createRef: () => createRef,
  domNodeToVNode: () => domNodeToVNode2,
  getMimeType: () => getMimeType2,
  getRegisteredEventKeys: () => getRegisteredEventKeys2,
  getRegisteredEventTypes: () => getRegisteredEventTypes2,
  getRenderer: () => getRenderer2,
  getTransitionStyles: () => getTransitionStyles2,
  h: () => h,
  handleLifecycleEventsForOnMount: () => handleLifecycleEventsForOnMount2,
  htmlStringToVNodes: () => htmlStringToVNodes2,
  installReactive: () => installReactive,
  isCommentVNode: () => isCommentVNode2,
  isHTML: () => isHTML2,
  isMarkup: () => isMarkup2,
  isRef: () => isRef,
  isSVG: () => isSVG2,
  jsx: () => jsx,
  jsxDEV: () => jsxDEV,
  jsxs: () => jsxs,
  morph: () => morph2,
  nsMap: () => nsMap2,
  observeUnmount: () => observeUnmount2,
  onClearDelegatedEvents: () => onClearDelegatedEvents2,
  parseDOM: () => parseDOM2,
  parseEventPropName: () => parseEventPropName2,
  performTransition: () => performTransition2,
  queueCallback: () => queueCallback2,
  reactive: () => reactive,
  registerDelegatedEvent: () => registerDelegatedEvent2,
  removeDelegatedEvent: () => removeDelegatedEvent2,
  removeDelegatedEventByKey: () => removeDelegatedEventByKey2,
  renderMarkup: () => renderMarkup2,
  replaceDomWithVdom: () => replaceDomWithVdom2,
  resolveGlobals: () => resolveGlobals2,
  templateContent: () => templateContent,
  updateDomWithVdom: () => updateDomWithVdom2
});
var queueCallback2 = (cb) => (...args) => queueMicrotask(() => cb(...args));
var CAPTURE_ONLY_EVENTS2 = /* @__PURE__ */ new Set([
  "focus",
  "blur",
  "scroll",
  "mouseenter",
  "mouseleave"
  // Note: focusin/focusout DO bubble, so they're not included here
]);
var elementHandlerMap2 = /* @__PURE__ */ new WeakMap();
var slotListeners2 = /* @__PURE__ */ new WeakMap();
var activeDispatches2 = /* @__PURE__ */ new WeakMap();
var parseEventPropName2 = (propName) => {
  if (!propName.startsWith("on")) return null;
  const raw = propName.slice(2);
  if (!raw) return null;
  const lower2 = raw.toLowerCase();
  const isCapture = lower2.endsWith("capture");
  const eventType = isCapture ? lower2.slice(0, -"capture".length) : lower2;
  if (!eventType) return null;
  return { eventType, capture: isCapture };
};
var getOrCreateElementHandlers2 = (el2) => {
  const existing2 = elementHandlerMap2.get(el2);
  if (existing2) return existing2;
  const created = /* @__PURE__ */ new Map();
  elementHandlerMap2.set(el2, created);
  return created;
};
var runSlot2 = (target, eventType, phase2, event) => {
  const handler = elementHandlerMap2.get(target)?.get(eventType)?.[phase2];
  if (!handler) return;
  const dispatchKey = `${eventType}:${phase2}`;
  let active2 = activeDispatches2.get(target);
  if (active2?.has(dispatchKey)) return;
  if (!active2) {
    active2 = /* @__PURE__ */ new Set();
    activeDispatches2.set(target, active2);
  }
  active2.add(dispatchKey);
  try {
    handler.call(target, event);
  } finally {
    active2.delete(dispatchKey);
  }
};
var setSlot2 = (target, eventType, phase2, entry, handler) => {
  entry[phase2] = handler;
  const key = `${eventType}:${phase2}`;
  const capture = phase2 === "capture";
  let byKey = slotListeners2.get(target);
  const installed2 = byKey?.get(key);
  if (handler && !installed2) {
    if (!byKey) {
      byKey = /* @__PURE__ */ new Map();
      slotListeners2.set(target, byKey);
    }
    const trampoline = (event) => runSlot2(target, eventType, phase2, event);
    byKey.set(key, trampoline);
    target.addEventListener(eventType, trampoline, capture);
  } else if (!handler && installed2) {
    byKey.delete(key);
    target.removeEventListener(eventType, installed2, capture);
  }
};
var clearPhase2 = (target, eventType, entry, phase2) => {
  setSlot2(target, eventType, phase2, entry, void 0);
  const setKey = phase2 === "capture" ? "captureSet" : "bubbleSet";
  for (const handler of entry[setKey] ?? [])
    target.removeEventListener(eventType, handler, phase2 === "capture");
  entry[setKey] = void 0;
};
var registerDelegatedEvent2 = (element, eventType, handler, options = {}) => {
  const capture = options.capture || CAPTURE_ONLY_EVENTS2.has(eventType);
  const phase2 = capture ? "capture" : "bubble";
  const byEvent = getOrCreateElementHandlers2(element);
  const entry = byEvent.get(eventType) ?? {};
  byEvent.set(eventType, entry);
  if (options.multi) {
    const setKey = capture ? "captureSet" : "bubbleSet";
    const set2 = entry[setKey] ??= /* @__PURE__ */ new Set();
    if (!set2.has(handler)) {
      set2.add(handler);
      element.addEventListener(eventType, handler, capture);
    }
  } else {
    setSlot2(element, eventType, phase2, entry, handler);
  }
};
var isEntryEmpty2 = (entry) => !entry.capture && !entry.bubble && (!entry.captureSet || entry.captureSet.size === 0) && (!entry.bubbleSet || entry.bubbleSet.size === 0);
var removeDelegatedEvent2 = (target, eventType, handler, _options = {}) => {
  const byEvent = elementHandlerMap2.get(target);
  if (!byEvent) return;
  const entry = byEvent.get(eventType);
  if (!entry) return;
  if (handler) {
    for (const phase2 of ["capture", "bubble"]) {
      const set2 = phase2 === "capture" ? entry.captureSet : entry.bubbleSet;
      if (set2?.delete(handler))
        target.removeEventListener(eventType, handler, phase2 === "capture");
      if (entry[phase2] === handler)
        setSlot2(target, eventType, phase2, entry, void 0);
    }
  } else {
    clearPhase2(target, eventType, entry, "capture");
    clearPhase2(target, eventType, entry, "bubble");
  }
  if (isEntryEmpty2(entry)) {
    byEvent.delete(eventType);
  }
};
var clearHooks2 = /* @__PURE__ */ new Set();
var onClearDelegatedEvents2 = (hook) => {
  clearHooks2.add(hook);
  return () => {
    clearHooks2.delete(hook);
  };
};
var clearDelegatedEvents2 = (target) => {
  const byEvent = elementHandlerMap2.get(target);
  if (byEvent) {
    for (const [eventType, entry] of byEvent) {
      clearPhase2(target, eventType, entry, "capture");
      clearPhase2(target, eventType, entry, "bubble");
    }
    byEvent.clear();
  }
  for (const hook of clearHooks2) hook(target);
};
var clearDelegatedEventsDeep2 = (root) => {
  clearDelegatedEvents2(root);
  const doc = root.ownerDocument;
  if (!doc) return;
  const walker = doc.createTreeWalker(
    root,
    1
    /* NodeFilter.SHOW_ELEMENT */
  );
  let node = walker.nextNode();
  while (node) {
    clearDelegatedEvents2(node);
    node = walker.nextNode();
  }
};
var getRegisteredEventTypes2 = (element) => {
  const byEvent = elementHandlerMap2.get(element);
  if (!byEvent) return /* @__PURE__ */ new Set();
  return new Set(byEvent.keys());
};
var getRegisteredEventKeys2 = (element) => {
  const byEvent = elementHandlerMap2.get(element);
  if (!byEvent) return /* @__PURE__ */ new Set();
  const keys2 = /* @__PURE__ */ new Set();
  for (const [eventType, entry] of byEvent) {
    if (entry.bubble || entry.bubbleSet?.size) keys2.add(`${eventType}:bubble`);
    if (entry.capture || entry.captureSet?.size)
      keys2.add(`${eventType}:capture`);
  }
  return keys2;
};
var removeDelegatedEventByKey2 = (element, eventType, phase2) => {
  const byEvent = elementHandlerMap2.get(element);
  if (!byEvent) return;
  const entry = byEvent.get(eventType);
  if (!entry) return;
  clearPhase2(element, eventType, entry, phase2);
  if (isEntryEmpty2(entry)) byEvent.delete(eventType);
};
var FROM_DOM_MARKER2 = /* @__PURE__ */ Symbol("defuss-morph.from-dom");
var COMMENT_TYPE2 = "#comment";
var isCommentVNode2 = (value) => !!value && typeof value === "object" && value.type === COMMENT_TYPE2;
var HTML_BOOLEAN_ATTRIBUTES2 = /* @__PURE__ */ new Set([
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
var domAttributeToVNodeValue2 = (attr) => HTML_BOOLEAN_ATTRIBUTES2.has(attr.name.toLowerCase()) ? true : attr.value;
function parseDOM2(input2, type, Parser) {
  return new Parser().parseFromString(input2, type);
}
function isSVG2(input2, Parser) {
  const doc = parseDOM2(input2, "image/svg+xml", Parser);
  if (!doc.documentElement) return false;
  return doc.documentElement.nodeName.toLowerCase() === "svg";
}
function isHTML2(input2, Parser) {
  const doc = parseDOM2(input2, "text/html", Parser);
  return doc.documentElement.querySelectorAll("*").length > 2;
}
var isMarkup2 = (input2, Parser) => input2.indexOf("<") > -1 && input2.indexOf(">") > -1 && (isHTML2(input2, Parser) || isSVG2(input2, Parser));
function renderMarkup2(markup, Parser, doc) {
  const parsed = doc ? doc : parseDOM2(markup, getMimeType2(markup, Parser), Parser);
  if (parsed.body) return Array.from(parsed.body.childNodes);
  return parsed.documentElement ? [parsed.documentElement] : [];
}
function getMimeType2(input2, Parser) {
  if (isSVG2(input2, Parser)) {
    return "image/svg+xml";
  }
  return "text/html";
}
var templateContent = (element) => element.localName === "template" ? element.content : void 0;
function domNodeToVNode2(node) {
  if (node.nodeType === 3) {
    return node.nodeValue || "";
  }
  if (node.nodeType === 1) {
    const element = node;
    const attributes = {};
    for (let i = 0; i < element.attributes.length; i++) {
      const attr = element.attributes[i];
      attributes[attr.name] = domAttributeToVNodeValue2(attr);
    }
    const children = [];
    for (let child = (templateContent(element) ?? element).firstChild; child; child = child.nextSibling) {
      children.push(domNodeToVNode2(child));
    }
    attributes[FROM_DOM_MARKER2] = true;
    return { type: element.localName, attributes, children };
  }
  if (node.nodeType === 8) {
    return { type: COMMENT_TYPE2, value: node.nodeValue ?? "" };
  }
  return "";
}
var inertDocuments = /* @__PURE__ */ new WeakMap();
var DOCUMENT_START2 = /^\s*(?:<!--[\s\S]*?-->\s*)*<(?:!doctype|html|head|body)[\s>/]/i;
function htmlStringToVNodes2(html, Parser) {
  if (DOCUMENT_START2.test(html)) {
    return toVNodes(new Parser().parseFromString(html, "text/html").body.childNodes);
  }
  let inert2 = inertDocuments.get(Parser);
  if (!inert2) {
    inert2 = new Parser().parseFromString("", "text/html");
    inertDocuments.set(Parser, inert2);
  }
  const template = inert2.createElement("template");
  template.innerHTML = html;
  return toVNodes(template.content.childNodes);
}
function toVNodes(nodes) {
  const vNodes = [];
  for (let i = 0; i < nodes.length; i++) {
    const vnode = domNodeToVNode2(nodes[i]);
    if (vnode !== "") vNodes.push(vnode);
  }
  return vNodes;
}
var CLASS_ATTRIBUTE_NAME2 = "class";
var XLINK_ATTRIBUTE_NAME2 = "xlink";
var XMLNS_ATTRIBUTE_NAME2 = "xmlns";
var REF_ATTRIBUTE_NAME2 = "ref";
var DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE2 = "dangerouslySetInnerHTML";
var nsMap2 = {
  [XMLNS_ATTRIBUTE_NAME2]: "http://www.w3.org/2000/xmlns/",
  [XLINK_ATTRIBUTE_NAME2]: "http://www.w3.org/1999/xlink",
  svg: "http://www.w3.org/2000/svg"
};
var observeUnmount2 = (domNode, onUnmount) => {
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
var handleLifecycleEventsForOnMount2 = (newEl) => {
  if (typeof newEl?.$onMount === "function") {
    newEl.$onMount(newEl);
    newEl.$onMount = null;
  }
  if (typeof newEl?.$onUnmount === "function" && !unmountObserved.has(newEl)) {
    unmountObserved.add(newEl);
    observeUnmount2(newEl, () => {
      unmountObserved.delete(newEl);
      newEl.$onUnmount?.(newEl);
    });
  }
};
var getRenderer2 = (document2) => {
  const renderer = {
    hasElNamespace: (domElement) => domElement.namespaceURI === nsMap2.svg,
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
      if (isCommentVNode2(virtualNode)) {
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
          newEl = document2.createElementNS(nsMap2.svg, vNode.type);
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
        handleLifecycleEventsForOnMount2(newEl);
      }
      return newEl;
    },
    createTextNode: (text2, domElement) => {
      const node = document2.createTextNode(text2.toString());
      if (domElement) {
        domElement.appendChild(node);
      }
      return node;
    },
    createChildElements: (virtualChildren, domElement) => {
      const children = [];
      for (let i = 0; i < virtualChildren.length; i++) {
        const virtualChild = virtualChildren[i];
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
      if (name === DANGEROUSLY_SET_INNER_HTML_ATTRIBUTE2) return;
      if (value === null) {
        if (name === "key") {
          delete domElement._defussKey;
          return;
        }
        if (name === REF_ATTRIBUTE_NAME2 || parseEventPropName2(name)) return;
        const attr = name === "className" ? CLASS_ATTRIBUTE_NAME2 : name;
        const nsEnd = attr.match(/[A-Z]/)?.index;
        if (renderer.hasElNamespace(domElement) && nsEnd) {
          const ns = attr.substring(0, nsEnd).toLowerCase();
          const namespace = nsMap2[ns];
          if (namespace && (ns === XLINK_ATTRIBUTE_NAME2 || ns === XMLNS_ATTRIBUTE_NAME2)) {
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
      if (name === REF_ATTRIBUTE_NAME2 && typeof value !== "function") {
        value.current = domElement;
        domElement._defussRef = value;
        return;
      }
      const parsed = parseEventPropName2(name);
      if (parsed && typeof value === "function") {
        const { eventType, capture } = parsed;
        if (eventType === "mount") {
          domElement.$onMount = queueCallback2(value);
          return;
        }
        if (eventType === "unmount") {
          domElement.$onUnmount = queueCallback2(value);
          return;
        }
        registerDelegatedEvent2(
          domElement,
          eventType,
          value,
          { capture }
        );
        return;
      }
      if (name === "className") {
        name = CLASS_ATTRIBUTE_NAME2;
      }
      if (name === CLASS_ATTRIBUTE_NAME2 && Array.isArray(value)) {
        value = value.filter((val) => !!val).join(" ");
      }
      const nsEndIndex = name.match(/[A-Z]/)?.index;
      if (renderer.hasElNamespace(domElement) && nsEndIndex) {
        const ns = name.substring(0, nsEndIndex).toLowerCase();
        const attrName = name.substring(nsEndIndex, name.length).toLowerCase();
        const namespace = nsMap2[ns] || null;
        domElement.setAttributeNS(
          namespace,
          ns === XLINK_ATTRIBUTE_NAME2 || ns === XMLNS_ATTRIBUTE_NAME2 ? `${ns}:${attrName}` : name,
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
      for (let i = 0; i < attrNames.length; i++) {
        renderer.setAttribute(
          attrNames[i],
          virtualNode.attributes[attrNames[i]],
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
  for (let i = 0; i < n; i++) {
    const value = values[i];
    if (value < 0) continue;
    let low = 0;
    let high = length;
    while (low < high) {
      const mid = low + high >> 1;
      if (values[tails[mid]] < value) low = mid + 1;
      else high = mid;
    }
    previous[i] = low > 0 ? tails[low - 1] : -1;
    tails[low] = i;
    if (low === length) length++;
  }
  for (let i = length > 0 ? tails[length - 1] : -1; i >= 0; i = previous[i]) marked[i] = 1;
  return marked;
};
var areDomNodesEqual2 = (oldNode, newNode) => {
  if (oldNode === newNode) return true;
  if (oldNode.nodeType !== newNode.nodeType) return false;
  if (oldNode.nodeType === 1) {
    const oldElement = oldNode;
    const newElement = newNode;
    if (oldElement.tagName !== newElement.tagName) return false;
    const oldAttrs = oldElement.attributes;
    const newAttrs = newElement.attributes;
    if (oldAttrs.length !== newAttrs.length) return false;
    for (let i = 0; i < oldAttrs.length; i++) {
      const oldAttr = oldAttrs[i];
      const newAttrValue = newElement.getAttribute(oldAttr.name);
      if (oldAttr.value !== newAttrValue) return false;
    }
  }
  if (oldNode.nodeType === 3 || oldNode.nodeType === 8) {
    if (oldNode.nodeValue !== newNode.nodeValue) return false;
  }
  return true;
};
function isTextLike2(value) {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}
function isVNode$1(value) {
  return Boolean(
    value && typeof value === "object" && "type" in value
  );
}
function toValidChild2(child, lenient = false) {
  if (child == null) return child;
  if (isTextLike2(child)) return child;
  if (isVNode$1(child)) return child;
  if (lenient && child && typeof child === "object" && "attributes" in child)
    return child;
  return void 0;
}
function normalizeChildren2(input2, lenient = false) {
  const raw = [];
  const pushChild = (child) => {
    if (Array.isArray(child)) {
      child.forEach(pushChild);
      return;
    }
    const valid2 = toValidChild2(child, lenient);
    if (typeof valid2 === "undefined") return;
    if (isVNode$1(valid2) && (valid2.type === "fragment" || valid2.type === "Fragment")) {
      const nested = Array.isArray(valid2.children) ? valid2.children : [];
      nested.forEach(pushChild);
      return;
    }
    if (valid2 === null || typeof valid2 === "undefined" || typeof valid2 === "boolean")
      return;
    raw.push(valid2);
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
function getVNodeMatchKey2(child) {
  if (!child || typeof child !== "object") return null;
  const key = child.attributes?.key;
  if (typeof key === "string" || typeof key === "number")
    return `k:${String(key)}`;
  const id = child.attributes?.id;
  if (typeof id === "string" && id.length > 0) return `id:${id}`;
  return null;
}
function describePatchItem2(child) {
  if (child && typeof child === "object") {
    return `<${typeof child.type === "string" ? child.type : "component"}>`;
  }
  return "plain text";
}
function getDomMatchKeys2(node) {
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
function areNodeAndChildMatching2(domNode, child) {
  if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") {
    return domNode.nodeType === 3;
  }
  if (isCommentVNode2(child)) return domNode.nodeType === 8;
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
function createDomFromChild2(child, globals) {
  const renderer = getRenderer2(globals.window.document);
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
function shouldPreserveFormStateAttribute2(el2, attrName, vnode) {
  const tag = el2.tagName.toLowerCase();
  const hasExplicit = declares(vnode.attributes ?? {}, attrName);
  if (hasExplicit) return false;
  if (tag === "input") return attrName === "value" || attrName === "checked";
  if (tag === "textarea") return attrName === "value";
  if (tag === "select") return attrName === "value";
  return false;
}
function patchElementInPlace2(el2, vnode, globals, mergeAttributes = false) {
  const renderer = getRenderer2(globals.window.document);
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
      if (shouldPreserveFormStateAttribute2(el2, name, vnode)) continue;
      el2.removeAttribute(name);
    }
  }
  const preserveDelegatedHandlers = mergeAttributes || Boolean(nextAttrs[FROM_DOM_MARKER2]);
  if (!preserveDelegatedHandlers) {
    const registeredKeys = getRegisteredEventKeys2(el2);
    const nextEventKeys = /* @__PURE__ */ new Set();
    for (const propName of Object.keys(nextAttrs)) {
      const parsed = parseEventPropName2(propName);
      if (parsed && typeof nextAttrs[propName] === "function") {
        const phase2 = parsed.capture ? "capture" : "bubble";
        nextEventKeys.add(`${parsed.eventType}:${phase2}`);
      }
    }
    for (const key of registeredKeys) {
      if (!nextEventKeys.has(key)) {
        const [eventType, phase2] = key.split(":");
        removeDelegatedEventByKey2(
          el2,
          eventType,
          phase2
        );
      }
    }
  }
  renderer.setAttributes(vnode, el2);
  handleLifecycleEventsForOnMount2(el2);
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
  if (mergeAttributes && (vnode.children === void 0 || vnode.children.length === 0 && nextAttrs[FROM_DOM_MARKER2]))
    return;
  morphDomDirect2(el2, vnode.children ?? [], globals);
}
function replaceNode2(old, next) {
  if (old.nodeType === 1)
    clearDelegatedEventsDeep2(old);
  old.parentNode?.replaceChild(next, old);
}
function morphNode2(domNode, child, globals, mergeAttributes = false) {
  if (typeof child === "string" || typeof child === "number" || typeof child === "boolean") {
    const text2 = String(child);
    if (domNode.nodeType === 3) {
      if (domNode.nodeValue !== text2) domNode.nodeValue = text2;
      return domNode;
    }
    const next = globals.window.document.createTextNode(text2);
    replaceNode2(domNode, next);
    return next;
  }
  if (isCommentVNode2(child)) {
    const data = child.value ?? "";
    if (domNode.nodeType === 8) {
      if (domNode.nodeValue !== data) domNode.nodeValue = data;
      return domNode;
    }
    const next = globals.window.document.createComment(data);
    replaceNode2(domNode, next);
    return next;
  }
  if (child && typeof child === "object") {
    const newType = typeof child.type === "string" ? child.type : null;
    if (!newType) return domNode;
    if (domNode.nodeType !== 1) {
      const created = createDomFromChild2(child, globals);
      const first = Array.isArray(created) ? created[0] : created;
      if (!first) return null;
      domNode.parentNode?.replaceChild(first, domNode);
      handleLifecycleEventsForOnMount2(first);
      return first;
    }
    const el2 = domNode;
    const oldTag = el2.tagName.toLowerCase();
    const newTag = newType.toLowerCase();
    if (oldTag !== newTag) {
      const created = createDomFromChild2(child, globals);
      const first = Array.isArray(created) ? created[0] : created;
      if (!first) return null;
      replaceNode2(el2, first);
      handleLifecycleEventsForOnMount2(first);
      return first;
    }
    patchElementInPlace2(el2, child, globals, mergeAttributes);
    return el2;
  }
  if (domNode.nodeType === 1)
    clearDelegatedEventsDeep2(domNode);
  domNode.parentNode?.removeChild(domNode);
  return null;
}
var renderingNodes2 = /* @__PURE__ */ new WeakSet();
var pendingMorphs2 = /* @__PURE__ */ new Map();
var resolveGlobals2 = (el2, globals) => {
  if (globals) return globals;
  const win = el2?.ownerDocument?.defaultView ?? globalThis;
  return { window: win };
};
function isAncestorRendering2(el2) {
  let current2 = el2.parentElement;
  while (current2) {
    if (renderingNodes2.has(current2)) return true;
    current2 = current2.parentElement;
  }
  return false;
}
function flushPendingMorphs2() {
  if (pendingMorphs2.size === 0) return;
  const snapshot2 = [...pendingMorphs2.entries()];
  pendingMorphs2.clear();
  for (const [el2, { vdom, globals, mode }] of snapshot2) {
    if (!el2.isConnected) continue;
    updateDomWithVdom2(el2, vdom, globals, mode);
  }
}
function updateDomWithVdom2(parentElement, newVDOM, globals, mode = "replace") {
  const resolvedGlobals = resolveGlobals2(parentElement, globals);
  if (renderingNodes2.has(parentElement) || isAncestorRendering2(parentElement)) {
    pendingMorphs2.set(parentElement, {
      vdom: newVDOM,
      globals: resolvedGlobals,
      mode
    });
    return;
  }
  renderingNodes2.add(parentElement);
  try {
    morphDomDirect2(parentElement, newVDOM, resolvedGlobals, mode);
  } finally {
    renderingNodes2.delete(parentElement);
  }
  flushPendingMorphs2();
}
function morphDiff2(targetRoot, patchItems, globals) {
  const keyedPool = /* @__PURE__ */ new Map();
  for (const node of Array.from(targetRoot.childNodes)) {
    for (const k of getDomMatchKeys2(node)) {
      if (!keyedPool.has(k)) keyedPool.set(k, node);
    }
  }
  for (const item of patchItems) {
    if (typeof item === "string" && item.trim() === "") continue;
    if (isCommentVNode2(item)) continue;
    const key = getVNodeMatchKey2(item);
    if (!key) {
      throw new Error(
        `morph diff: patch items must be elements with a key or id attribute (got ${describePatchItem2(item)})`
      );
    }
    const match = keyedPool.get(key);
    if (match) {
      const patchItem = item && typeof item === "object" && !item.type ? { ...item, type: match.tagName.toLowerCase() } : item;
      morphNode2(match, patchItem, globals, true);
      continue;
    }
    if (!item?.type) {
      throw new Error(
        `morph diff: new (unmatched) patch items must declare a tag (type), got key/id "${key}"`
      );
    }
    const created = createDomFromChild2(item, globals) ?? [];
    for (const node of created) {
      targetRoot.appendChild(node);
      handleLifecycleEventsForOnMount2(node);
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
  const active2 = doc?.activeElement;
  const holdsFocus = !!active2 && active2 !== doc.body && node.contains(active2);
  let selection;
  if (holdsFocus) {
    try {
      if (active2.selectionStart !== null && active2.selectionStart !== void 0) {
        selection = [active2.selectionStart, active2.selectionEnd ?? active2.selectionStart, active2.selectionDirection ?? "none"];
      }
    } catch {
      selection = void 0;
    }
  }
  parent.insertBefore(node, anchor);
  if (holdsFocus && active2.isConnected && doc.activeElement !== active2) {
    active2.focus({ preventScroll: true });
    if (selection) active2.setSelectionRange(...selection);
  }
}
function patchByPosition(targetRoot, nextChildren, globals) {
  const live2 = targetRoot.childNodes;
  if (live2.length !== nextChildren.length) return false;
  for (let c = 0; c < nextChildren.length; c++) {
    const node = live2[c];
    const child = nextChildren[c];
    if (getVNodeMatchKey2(child) !== null || !areNodeAndChildMatching2(node, child)) return false;
    if (node.nodeType === 1 && getDomMatchKeys2(node).length > 0) return false;
  }
  for (let c = 0; c < nextChildren.length; c++) morphNode2(live2[c], nextChildren[c], globals);
  return true;
}
function morphDomDirect2(parentElement, newVDOM, globals, mode = "replace") {
  const el2 = parentElement;
  const isCustomElement = el2.tagName.includes("-");
  const targetRoot = templateContent(parentElement) ?? (el2.shadowRoot && !isCustomElement ? el2.shadowRoot : parentElement);
  const nextChildren = normalizeChildren2(newVDOM, mode === "diff");
  if (mode === "diff") {
    morphDiff2(targetRoot, nextChildren, globals);
    return;
  }
  if (patchByPosition(targetRoot, nextChildren, globals)) return;
  const existing2 = Array.from(targetRoot.childNodes);
  const keyedPool = /* @__PURE__ */ new Map();
  const nodeKeys = [];
  const unkeyedPool = [];
  for (let i = 0; i < existing2.length; i++) {
    const keys2 = getDomMatchKeys2(existing2[i]);
    if (keys2.length > 0) {
      nodeKeys[i] = keys2;
      let addedToKeyedPool = false;
      for (const k of keys2) {
        if (!keyedPool.has(k)) {
          keyedPool.set(k, i);
          addedToKeyedPool = true;
        }
      }
      if (!addedToKeyedPool) {
        unkeyedPool.push(i);
      }
    } else {
      unkeyedPool.push(i);
    }
  }
  const consumeKeyedNode = (i) => {
    for (const k of nodeKeys[i] ?? []) {
      if (keyedPool.get(k) === i) keyedPool.delete(k);
    }
  };
  const takeUnkeyedMatch = (child) => {
    for (let j = 0; j < unkeyedPool.length; j++) {
      const i = unkeyedPool[j];
      if (areNodeAndChildMatching2(existing2[i], child)) {
        unkeyedPool.splice(j, 1);
        return i;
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
    const key = getVNodeMatchKey2(child);
    let i = -1;
    if (key) {
      const hit = keyedPool.get(key);
      if (hit !== void 0) {
        i = hit;
        consumeKeyedNode(hit);
      }
    } else {
      i = takeUnkeyedMatch(child);
    }
    matched[c] = i;
    if (i >= 0) {
      if (i < previous) inOrder = false;
      previous = i;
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
    const anchor = anchorAt < count ? existing2[matched[anchorAt]] : null;
    const child = nextChildren[c];
    if (matched[c] >= 0) {
      const match = existing2[matched[c]];
      if (!staying(c)) moveNode(targetRoot, match, anchor);
      morphNode2(match, child, globals);
      continue;
    }
    const created = createDomFromChild2(child, globals);
    if (!created || Array.isArray(created) && created.length === 0) continue;
    const nodes = Array.isArray(created) ? created : [created];
    for (const node of nodes) {
      targetRoot.insertBefore(node, anchor);
      handleLifecycleEventsForOnMount2(node);
    }
  }
  const remaining = /* @__PURE__ */ new Set();
  for (const i of unkeyedPool) remaining.add(existing2[i]);
  for (const i of keyedPool.values()) remaining.add(existing2[i]);
  for (const node of remaining) {
    if (node.parentNode === targetRoot) {
      if (node.nodeType === 1) {
        clearDelegatedEventsDeep2(node);
      }
      targetRoot.removeChild(node);
    }
  }
}
function replaceDomWithVdom2(parentElement, newVDOM, globals) {
  const resolvedGlobals = resolveGlobals2(parentElement, globals);
  while (parentElement.firstChild) {
    const child = parentElement.firstChild;
    if (child.nodeType === 1)
      clearDelegatedEventsDeep2(child);
    parentElement.removeChild(child);
  }
  const renderer = getRenderer2(resolvedGlobals.window.document);
  const newDom = renderer.createElementOrElements(
    newVDOM
  );
  if (Array.isArray(newDom)) {
    for (const node of newDom) {
      if (node) {
        parentElement.appendChild(node);
        handleLifecycleEventsForOnMount2(node);
      }
    }
  } else if (newDom) {
    parentElement.appendChild(newDom);
    handleLifecycleEventsForOnMount2(newDom);
  }
}
var injectShakeKeyframes2 = (doc) => {
  if (!doc) return;
  if (!doc.getElementById("defuss-shake")) {
    const style = doc.createElement("style");
    style.id = "defuss-shake";
    style.textContent = "@keyframes shake{0%,100%{transform:translate3d(0,0,0)}10%,30%,50%,70%,90%{transform:translate3d(-10px,0,0)}20%,40%,60%,80%{transform:translate3d(10px,0,0)}}";
    doc.head.appendChild(style);
  }
};
var getTransitionStyles2 = (type, duration, easing = "ease-in-out") => {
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
      injectShakeKeyframes2(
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
var applyStyles2 = (el2, styles) => Object.entries(styles).forEach(
  ([k, v]) => el2.style.setProperty(k, String(v))
);
var DEFAULT_TRANSITION_CONFIG2 = {
  type: "fade",
  duration: 300,
  easing: "ease-in-out",
  delay: 0,
  target: "parent"
};
var wait2 = (ms) => new Promise((r) => setTimeout(r, ms));
var performCrossfade2 = async (element, updateCallback, duration, easing) => {
  const originalStyle = element.style.cssText;
  const snapshot2 = element.cloneNode(true);
  const doc = element.ownerDocument;
  try {
    const rect = element.getBoundingClientRect();
    const top = rect.top + (doc.defaultView?.scrollY ?? 0);
    const left = rect.left + (doc.defaultView?.scrollX ?? 0);
    snapshot2.style.cssText = `position:absolute;top:${top}px;left:${left}px;width:${rect.width}px;height:${rect.height}px;opacity:1;transition:opacity ${duration}ms ${easing};z-index:1000;`;
    element.style.opacity = "0";
    element.style.transition = `opacity ${duration}ms ${easing}`;
    doc.body.appendChild(snapshot2);
    await updateCallback();
    void element.offsetHeight;
    snapshot2.style.opacity = "0";
    element.style.opacity = "1";
    await wait2(duration);
    doc.body.removeChild(snapshot2);
  } catch (error) {
    if (snapshot2.parentElement) doc.body.removeChild(snapshot2);
    throw error;
  } finally {
    element.style.cssText = originalStyle;
  }
};
var performTransition2 = async (element, updateCallback, config = {}) => {
  const {
    type = "fade",
    duration = 300,
    easing = "ease-in-out",
    delay: delay2 = 0
  } = { ...DEFAULT_TRANSITION_CONFIG2, ...config };
  if (type === "none") {
    await updateCallback();
    return;
  }
  if (delay2 > 0) await wait2(delay2);
  if (type === "fade") {
    await performCrossfade2(element, updateCallback, duration, easing);
    return;
  }
  const styles = config.styles || getTransitionStyles2(type, duration, easing);
  const originalTransition = element.style.transition;
  const originalAnimation = element.style.animation;
  try {
    if (type === "shake") {
      element.style.animation = "none";
      void element.offsetHeight;
    }
    applyStyles2(element, styles.exit);
    void element.offsetHeight;
    applyStyles2(element, styles.exitActive);
    await wait2(duration);
    await updateCallback();
    applyStyles2(element, styles.enter);
    void element.offsetHeight;
    applyStyles2(element, styles.enterActive);
    await wait2(duration);
    element.style.transition = originalTransition;
    element.style.animation = originalAnimation;
  } catch (error) {
    element.style.transition = originalTransition;
    element.style.animation = originalAnimation;
    throw error;
  }
};
var inflightTransitions2 = /* @__PURE__ */ new WeakMap();
var morph2 = (el2, newContent, options = {}) => {
  const globals = resolveGlobals2(el2);
  const win = globals.window;
  const mode = options.diff ? "diff" : "replace";
  const apply = (content) => updateDomWithVdom2(
    el2,
    typeof content === "string" ? htmlStringToVNodes2(content, win.DOMParser) : content,
    globals,
    mode
  );
  const transition = options.transition;
  if (transition && transition.type !== "none") {
    const config = { ...DEFAULT_TRANSITION_CONFIG2, ...transition };
    const transitionTarget = config.target === "self" ? el2 : el2.parentElement;
    if (!transitionTarget) {
      apply(newContent);
      return Promise.resolve();
    }
    const slot2 = { content: newContent };
    inflightTransitions2.set(el2, slot2);
    return performTransition2(
      transitionTarget,
      // apply the latest requested content — but only if this transition
      // still owns the slot; when a newer transition has taken it over (or
      // already completed and cleaned it up), this deferred update is stale
      // and must not clobber the newer content
      async () => {
        if (inflightTransitions2.get(el2) === slot2) apply(slot2.content);
      },
      config
    ).finally(() => {
      if (inflightTransitions2.get(el2) === slot2) inflightTransitions2.delete(el2);
    });
  }
  const slot = inflightTransitions2.get(el2);
  if (slot) slot.content = newContent;
  apply(newContent);
};
var toChildren$1 = (children) => children === void 0 ? [] : Array.isArray(children) ? children.flat(Infinity) : [children];
var isVNode2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value) && "type" in value;
var Fragment = (props) => toChildren$1(props?.children);
function jsx(type, props, key) {
  const { children, ...attributes } = props ?? {};
  const resolvedKey = key ?? attributes.key;
  if (resolvedKey !== void 0) attributes.key = resolvedKey;
  if (typeof type === "function") {
    const result = type(children === void 0 ? attributes : { ...attributes, children });
    return resolvedKey !== void 0 && isVNode2(result) && result.attributes?.key === void 0 ? { ...result, attributes: { ...result.attributes, key: resolvedKey } } : result;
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
var isElement2 = (value) => typeof value === "object" && value !== null && value.nodeType === 1;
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
  if (isElement2(target)) return () => [target];
  if (isRef(target)) {
    if (!isElement2(target.current)) {
      throw new TypeError(
        "reactive: the ref has no element yet; call reactive() after the element is rendered (in onMount or later)"
      );
    }
    return () => isElement2(target.current) ? [target.current] : [];
  }
  if (target && typeof target.length === "number") {
    const elements3 = Array.from(target).filter(isElement2);
    return () => elements3;
  }
  throw new TypeError("reactive: the target must be an element, a ref or a list of elements");
};
function reactive(config, target) {
  const stores = toStores(config?.store, "reactive");
  if (typeof config.render !== "function") throw new TypeError("reactive: config.render must be a function");
  const elements3 = resolveTarget(target);
  if (config.signal?.aborted || elements3().length === 0) return () => {
  };
  const update = () => {
    for (const el2 of elements3()) morph2(el2, config.render());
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
    return htmlStringToVNodes2(content, Parser);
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
        mounted.set(el2, { unsubscribe: listen(stores, () => morph2(el2, render())), cleanup });
        morph2(el2, render());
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
var installReactive = (df$4) => {
  const fn = df$4?.fn;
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
  return df$4;
};

// node_modules/defuss-query/dist/dom.js
var isNode2 = (value) => !!value && typeof value === "object" && typeof value.nodeType === "number";
var isElement3 = (value) => isNode2(value) && value.nodeType === 1;
var isTarget2 = (value) => !!value && typeof value.addEventListener === "function";
var documentOf2 = (value) => {
  const doc = value?.document ?? (isNode2(value) ? value.nodeType === 9 ? value : value.ownerDocument : void 0) ?? globalThis.document;
  if (!doc)
    throw new Error("defuss-query: a DOM document or explicit context is required");
  return doc;
};
var elements2 = (items) => Array.from(items).filter(isElement3);
var tokens2 = (input2) => (typeof input2 === "string" ? input2 : input2.join(" ")).split(/\s+/).filter(Boolean);
var rootOf2 = (el2) => !el2.localName.includes("-") && el2.shadowRoot ? el2.shadowRoot : el2;
function createDomAdapter2(api) {
  const requireMorph = () => {
    if (typeof api.morph !== "function" || typeof api.getRenderer !== "function")
      throw new Error("defuss-query: load defuss-morph before creating or mutating DOM");
  };
  function parse(html, context) {
    requireMorph();
    const doc = documentOf2(context);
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
    for (let i = tags.length - 1; i >= 0; i--)
      input2 = `<${tags[i]}>${input2}</${tags[i]}>`;
    let result = api.htmlStringToVNodes(`<body>${input2}</body>`, Parser);
    for (const wrapper of tags) {
      const node = result.find((item) => !!item && typeof item === "object" && item.type === wrapper);
      result = node?.children ?? [];
    }
    return result;
  }
  function render(content, context, clone2 = false) {
    requireMorph();
    if (isNode2(content)) {
      if (content.nodeType === 11)
        return Array.from(content.childNodes).flatMap((node) => render(node, context, clone2));
      return [clone2 ? content.cloneNode(true) : content];
    }
    if (typeof content === "string")
      return parse(content, context).flatMap((item) => renderValue(item, context));
    if (content && typeof content === "object" && !("type" in content) && (Symbol.iterator in content || "length" in content)) {
      return Array.from(content).flatMap((item) => render(item, context, clone2));
    }
    return renderValue(content, context);
  }
  function renderValue(content, context) {
    if (content == null || typeof content === "boolean")
      return [];
    if (Array.isArray(content))
      return content.flatMap((item) => renderValue(item, context));
    const renderer = api.getRenderer(documentOf2(context));
    if (typeof content === "string" || typeof content === "number")
      return [renderer.createTextNode(String(content))];
    const vnode = content;
    if (vnode.type === "fragment" || vnode.type === "Fragment")
      return renderValue(vnode.children ?? [], context);
    if (typeof vnode.type !== "string")
      throw new TypeError("defuss-query: expected an intrinsic VNode with a string type");
    if (isElement3(context) && context.namespaceURI === "http://www.w3.org/2000/svg" && vnode.type !== "svg") {
      const holder = renderer.createElement({ type: "svg" });
      return [renderer.createElement(vnode, holder)];
    }
    return [renderer.createElement(vnode)];
  }
  function remove(node) {
    requireMorph();
    if (isElement3(node))
      api.clearDelegatedEventsDeep(node);
    node.parentNode?.removeChild(node);
  }
  function insert(target, content, position = "beforeend", clone2 = false) {
    requireMorph();
    const inside = position === "afterbegin" || position === "beforeend";
    const parent = inside ? isElement3(target) ? rootOf2(target) : target : target.parentNode;
    if (!parent)
      return [];
    const anchor = position === "afterbegin" ? parent.firstChild : position === "beforebegin" ? target : position === "afterend" ? target.nextSibling : null;
    const created = render(content, isElement3(parent) || parent.nodeType === 11 ? parent : documentOf2(parent), clone2);
    for (const node of created)
      if (node === parent || node.contains(parent))
        throw new DOMException("Cannot insert an ancestor into its descendant", "HierarchyRequestError");
    for (const node of created) {
      parent.insertBefore(node, anchor);
      if (isElement3(node))
        api.handleLifecycleEventsForOnMount(node);
    }
    return created;
  }
  function replace(target, content, clone2 = false) {
    if (!target.parentNode)
      return [];
    const nodes = render(content, target.parentNode, clone2);
    if (nodes.includes(target)) {
      if (nodes.length === 1)
        return nodes;
      throw new TypeError("defuss-query: replacement containing its target must contain only that target");
    }
    const inserted = insert(target, nodes, "beforebegin");
    remove(target);
    return inserted;
  }
  function morph3(target, content, options) {
    requireMorph();
    const snapshot2 = (item) => isNode2(item) ? item.nodeType === 11 ? Array.from(item.childNodes, (child) => api.domNodeToVNode(child)) : api.domNodeToVNode(item) : Array.isArray(item) ? item.map(snapshot2) : item;
    return api.morph(target, typeof content === "string" ? parse(content, target) : snapshot2(content), options);
  }
  function text2(target, value) {
    requireMorph();
    if (isElement3(target))
      morph3(target, [value]);
    else if (target.nodeType === 3 || target.nodeType === 4)
      target.nodeValue = value;
  }
  return { create: render, insert, replace, remove, morph: morph3, text: text2 };
}

// node_modules/defuss-query/dist/query.js
var _a2;
var QUERY_VERSION2 = "0.2.1";
var brand2 = /* @__PURE__ */ Symbol.for("defuss-query.factory");
var nativeListeners2 = /* @__PURE__ */ new WeakMap();
var detachListeners2 = (target, names, handler) => {
  const entries2 = nativeListeners2.get(target);
  if (!entries2)
    return;
  const kept = entries2.filter((entry) => {
    const match = (!names || names.includes(entry.type)) && (!handler || entry.handler === handler);
    if (match)
      target.removeEventListener(entry.type, entry.handler, entry.capture);
    return !match;
  });
  if (kept.length)
    nativeListeners2.set(target, kept);
  else
    nativeListeners2.delete(target);
};
var clearListeners2 = (target) => detachListeners2(target);
var styleName2 = (name) => name.startsWith("--") ? name : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
var propRecord2 = (target) => target;
var DfQuery2 = class extends Array {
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
    return new _a2(this.#runtime, items);
  }
  /** New selection from per-element traversal, dropping non-elements. */
  #walk(fn) {
    return this.#wrap(elements2(this).flatMap((el2) => Array.from(fn(el2)).filter(isElement3)));
  }
  /** First element of the selection, undefined when empty or non-element. */
  #first() {
    return isElement3(this[0]) ? this[0] : void 0;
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
    for (let i = 0; i < this.length; i++)
      if (callback.call(this[i], i, this[i]) === false)
        break;
    return this;
  }
  find(input2, thisArg) {
    if (typeof input2 === "function")
      return super.find(input2, thisArg);
    return this.#wrap(Array.from(this).flatMap((target) => "querySelectorAll" in target ? Array.from(target.querySelectorAll(input2)) : []));
  }
  filter(input2, thisArg) {
    return this.#wrap(super.filter(typeof input2 === "string" ? (value) => isElement3(value) && value.matches(input2) : input2, thisArg));
  }
  /** True when any element in the selection matches the selector. */
  is(selector) {
    return this.some((el2) => isElement3(el2) && el2.matches(selector));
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
    for (const el2 of elements2(this))
      if (value === null)
        el2.removeAttribute(name);
      else
        el2.setAttribute(name, String(value));
    return this;
  }
  prop(name, value) {
    if (arguments.length === 1)
      return this[0] ? propRecord2(this[0])[name] : void 0;
    if (["innerHTML", "outerHTML", "textContent", "innerText"].includes(name))
      throw new TypeError("defuss-query: use html(), text(), or replaceWith() for structural writes");
    for (const el2 of this)
      propRecord2(el2)[name] = value;
    return this;
  }
  data(name, value) {
    const first = this.#first();
    if (arguments.length === 1)
      return first?.dataset && Object.hasOwn(first.dataset, name) ? first.dataset[name] : void 0;
    for (const el2 of elements2(this)) {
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
      return el2 ? el2.ownerDocument.defaultView?.getComputedStyle(el2).getPropertyValue(styleName2(name)) : void 0;
    }
    const entries2 = typeof name === "string" ? [[name, value]] : Object.entries(name);
    for (const el2 of elements2(this))
      for (const [key, val] of entries2) {
        if (el2.style) {
          if (val === null)
            el2.style.removeProperty(styleName2(key));
          else
            el2.style.setProperty(styleName2(key), String(val));
        }
      }
    return this;
  }
  /** Add class tokens to every element. */
  addClass(names) {
    const list = tokens2(names);
    for (const el2 of elements2(this))
      el2.classList.add(...list);
    return this;
  }
  /** Remove class tokens; no argument clears the whole class attribute. */
  removeClass(names) {
    const list = names === void 0 ? void 0 : tokens2(names);
    for (const el2 of elements2(this))
      if (list)
        el2.classList.remove(...list);
      else
        el2.removeAttribute("class");
    return this;
  }
  /** Toggle class tokens, optionally forced on or off. */
  toggleClass(names, force) {
    const list = tokens2(names);
    for (const el2 of elements2(this))
      for (const name of list)
        if (force === void 0)
          el2.classList.toggle(name);
        else
          el2.classList.toggle(name, force);
    return this;
  }
  /** True when any element carries the class. */
  hasClass(name) {
    return elements2(this).some((el2) => el2.classList.contains(name));
  }
  val(value) {
    const controls = elements2(this).filter((el2) => "value" in el2);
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
    if (this.length !== 1 || !isElement3(this[0]) || this[0].localName !== "form")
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
      return Promise.all(elements2(this).map(async (el2) => {
        await this.#runtime.dom.morph(el2, content, options);
      })).then(() => this);
    for (const el2 of elements2(this))
      this.#runtime.dom.morph(el2, content, options);
    return this;
  }
  html(content, options) {
    if (arguments.length === 0) {
      const el2 = this.#first();
      return el2 ? rootOf2(el2).innerHTML : void 0;
    }
    return this.morph(content, options);
  }
  text(value) {
    if (arguments.length === 0)
      return Array.from(this, (el2) => isNode2(el2) ? (isElement3(el2) ? rootOf2(el2) : el2).textContent ?? "" : "").join("");
    for (const node of this)
      if (isNode2(node))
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
    const input2 = isNode2(content) && content.nodeType === 11 ? Array.from(content.childNodes) : content && typeof content === "object" && !isNode2(content) && !("type" in content) && (Symbol.iterator in content || "length" in content) ? Array.from(content) : content;
    const targets = Array.from(this).filter((item) => isNode2(item)).filter((node) => position === "afterbegin" || position === "beforeend" ? node.nodeType === 1 || node.nodeType === 11 : !!node.parentNode);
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
    const selection = typeof target === "string" ? this.#runtime.api(target, documentOf2(this[0])) : this.#runtime.api(target);
    return this.#wrap(selection.#insert(this, "beforeend"));
  }
  /**
   * Detach every node. Elements first run morph's cleanup, which removes
   * their morph-registered and on() listeners.
   */
  remove() {
    for (const node of Array.from(this).filter((item) => isNode2(item)))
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
      for (const name of tokens2(type)) {
        const listener = handler;
        if (isElement3(target)) {
          if (typeof this.#runtime.api.registerDelegatedEvent !== "function")
            throw new Error("defuss-query: load defuss-morph before on()");
          this.#runtime.api.onClearDelegatedEvents?.(clearListeners2);
        }
        target.addEventListener(name, listener, capture);
        const entries2 = nativeListeners2.get(target) ?? [];
        if (!entries2.some((entry) => entry.type === name && entry.handler === listener && entry.capture === capture))
          entries2.push({ type: name, handler: listener, capture });
        nativeListeners2.set(target, entries2);
      }
    return this;
  }
  off(type, handler) {
    const names = type === void 0 ? void 0 : tokens2(type);
    for (const target of this)
      detachListeners2(target, names, handler);
    return this;
  }
  /** Dispatch a bubbling, cancelable CustomEvent on every target. */
  trigger(type, detail) {
    for (const target of this) {
      const realm = isNode2(target) ? documentOf2(target).defaultView : target.window === target ? target : globalThis;
      const Ctor = realm?.CustomEvent ?? globalThis.CustomEvent;
      target.dispatchEvent(new Ctor(type, { detail, bubbles: true, cancelable: true }));
    }
    return this;
  }
};
_a2 = DfQuery2;
function createDf$2(morphApi) {
  const dollar = function(input2, context) {
    if (input2 == null || input2 === "")
      return new DfQuery2(runtime);
    if (typeof input2 === "function") {
      const doc = documentOf2(context);
      const invoke = () => input2(dollar);
      if (doc.readyState === "loading")
        doc.addEventListener("DOMContentLoaded", invoke, { once: true });
      else
        queueMicrotask(invoke);
      return new DfQuery2(runtime, [doc]);
    }
    if (typeof input2 === "string") {
      const root = context ?? documentOf2();
      return new DfQuery2(runtime, input2.trimStart().startsWith("<") ? runtime.dom.create(input2, root) : root.querySelectorAll(input2));
    }
    if (isTarget2(input2))
      return new DfQuery2(runtime, [input2]);
    if (typeof input2 === "object" && "type" in input2)
      return new DfQuery2(runtime, runtime.dom.create(input2, context ?? documentOf2()));
    if (typeof input2 === "object" && (Symbol.iterator in input2 || "length" in input2)) {
      const items = Array.from(input2);
      if (!items.every(isTarget2))
        throw new TypeError("defuss-query: collections must contain EventTargets");
      return new DfQuery2(runtime, items);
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
  const runtime = { api: dollar, dom: createDomAdapter2(dollar) };
  Object.defineProperties(dollar, {
    fn: { value: DfQuery2.prototype },
    dom: { value: runtime.dom },
    queryVersion: { value: QUERY_VERSION2 },
    [brand2]: { value: true }
  });
  return dollar;
}

// node_modules/defuss-query/dist/index.js
var df$3 = createDf$2(dist_exports);

// demo/firmware.ts
var size = 512 * 1024;
async function readFirmware(file) {
  if (file.size !== size) throw new Error("Choose a 512 KiB .bin flash image.");
  return new Uint8Array(await file.arrayBuffer());
}

// demo/best-of.ts
var categories = {
  PD: "Pads",
  LD: "Leads",
  BS: "Basses",
  PL: "Plucks",
  DR: "Drums",
  SQ: "Phrase sequences",
  ARP: "Arpeggios"
};
var GAP = 0.5;
var BOOT = 3.5;
function takeEvents(take, start, rate) {
  const reset = Array.from({ length: 16 }, (_, c) => [176 | c, 120, 0, 176 | c, 121, 0, 176 | c, 123, 0]).flatMap(
    (bytes) => [0, 3, 6].map((i) => ({ frame: start, bytes: Uint8Array.from(bytes.slice(i, i + 3)) }))
  );
  const at = (seconds2) => start + Math.round((GAP + seconds2) * rate);
  return [...reset, ...take.events.map(([time, ...bytes]) => ({ frame: at(time), bytes: Uint8Array.from(bytes) }))];
}
var takeEnd = (take, start, rate) => start + Math.round((GAP + take.seconds) * rate);
function describeTake(take) {
  const length = `${take.seconds.toFixed(1)} s`;
  if (!take.category) return `Demo song ${take.number} \xB7 ${length}`;
  return `${categories[take.category] ?? take.category} \xB7 ${take.kind === "performance" ? "performance" : "patch"} ${take.number} \xB7 ${length}`;
}

// demo/midi.ts
function fromInput(data, channel) {
  const status = data[0];
  if (status === void 0 || status < 128 || status >= 240) return null;
  if (channel && (status & 15) !== channel - 1) return null;
  const type = status & 240;
  const length = type === 192 || type === 208 ? 2 : 3;
  if (data.length < length) return null;
  const bytes = Uint8Array.of(type, data[1], data[2] ?? 0).subarray(0, length);
  if (bytes[1] > 127 || length === 3 && bytes[2] > 127) return null;
  if (type === 144 && bytes[2] === 0) return Uint8Array.of(128, bytes[1], 0);
  return bytes;
}
var layerOf = (note, split2) => note < split2 ? 0 : 1;

// demo/presets.ts
var jpBank = 352950;
var jpSize = 160;
var virusBankA = 327680;
var virusSize = 256;
var jpAmp = { attack: 54, decay: 55, sustain: 56, release: 57 };
var virusAmp = { attack: 59, decay: 60, sustain: 61, release: 63 };
var text = (bytes) => String.fromCharCode(...bytes.map((b) => b >= 32 && b < 127 ? b : 32)).replace(/\s+/g, " ").trim();
function readPrograms(model2, flash) {
  const jp = model2 === "jp8000";
  const start = jp ? jpBank : virusBankA;
  const size2 = jp ? jpSize : virusSize;
  if (start < 0 || start + 128 * size2 > flash.length) return [];
  const map = jp ? jpAmp : virusAmp;
  return Array.from({ length: 128 }, (_, n) => {
    const p = flash.subarray(start + n * size2, start + (n + 1) * size2);
    return {
      name: text(jp ? p.subarray(0, 16) : p.subarray(240, 250)),
      amp: {
        attack: p[map.attack] & 127,
        decay: p[map.decay] & 127,
        sustain: p[map.sustain] & 127,
        release: p[map.release] & 127
      },
      ...jp ? { mono: p[71] === 1 } : {}
    };
  });
}
function ampEdit(model2, stage, value) {
  const v = Math.max(0, Math.min(127, Math.round(value)));
  if (model2 === "virus-b") return Uint8Array.of(176, virusAmp[stage], v);
  const body = [1, 0, 64, jpAmp[stage], v];
  const sum = 128 - (body.reduce((a, b) => a + b, 0) & 127) & 127;
  return Uint8Array.of(240, 65, 16, 0, 6, 18, ...body, sum, 247);
}
var anchors = [0, 16, 32, 48, 64, 72, 80, 88, 96, 104, 112, 120, 127];
var times = {
  jp8000: {
    attack: [1, 2, 4, 110, 325, 470, 685, 925, 1375, 2110, 3220, 10795, 18625],
    decay: [95, 100, 320, 715, 1515, 2045, 2955, 3850, 5875, 8925, 13130, 19300, 27e3],
    release: [140, 150, 300, 735, 1515, 2040, 2965, 3885, 5850, 9030, 13070, 19300, 27e3]
  },
  "virus-b": {
    attack: [1, 5, 10, 25, 80, 160, 320, 630, 1260, 2520, 5035, 10065, 18500],
    decay: [15, 110, 360, 810, 1615, 2280, 3220, 4555, 6435, 9745, 14770, 22400, 31e3],
    release: [15, 110, 360, 810, 1615, 2285, 3225, 4560, 6445, 9760, 14790, 22400, 31e3]
  }
};
function seconds(model2, stage, value) {
  const t = times[model2][stage];
  const v = Math.max(0, Math.min(127, value));
  let i = 0;
  while (i < anchors.length - 2 && v > anchors[i + 1]) i++;
  const f = (v - anchors[i]) / (anchors[i + 1] - anchors[i]);
  return Math.exp(Math.log(t[i]) + f * (Math.log(t[i + 1]) - Math.log(t[i]))) / 1e3;
}
function parameter(model2, stage, time) {
  let best = 0;
  for (let v = 1; v <= 127; v++)
    if (Math.abs(Math.log(seconds(model2, stage, v)) - Math.log(Math.max(time, 1e-3))) < Math.abs(Math.log(seconds(model2, stage, best)) - Math.log(Math.max(time, 1e-3))))
      best = v;
  return best;
}
function adsr(model2, amp2) {
  return {
    attack: seconds(model2, "attack", amp2.attack),
    decay: seconds(model2, "decay", amp2.decay),
    sustain: amp2.sustain / 127,
    release: seconds(model2, "release", amp2.release),
    decayCurve: 0.7,
    releaseCurve: 0.7
  };
}
function splitLevels({ bassDb, leadDb }) {
  const gap = bassDb - leadDb;
  return [Math.min(0, Math.round(-gap)), Math.min(0, Math.round(gap))];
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
var bassline = [
  53,
  0,
  65,
  0,
  53,
  0,
  65,
  0,
  53,
  0,
  65,
  0,
  63,
  0,
  60,
  0,
  49,
  0,
  61,
  0,
  49,
  0,
  61,
  0,
  51,
  0,
  63,
  0,
  58,
  0,
  63,
  0
];
var pads = [
  [0, [53, 56, 60]],
  [8, [53, 56, 60, 63]],
  [16, [49, 53, 56]],
  [24, [51, 55, 58]]
];
var parts = ["melody", "bass", "lead"];
var offbeat = (roots) => roots.flatMap((r) => [0, 0, r, 0, 0, 0, r, 0]);
var octaves = (roots) => roots.flatMap((r) => [r, 0, r + 12, 0, r, 0, r + 12, 0]);
var halves = (chords) => chords.map((notes, i) => [i * 8, notes]);
var songs = [
  {
    id: "night-transit",
    title: "Night Transit",
    style: "Synthwave",
    key: "F minor",
    bpm: 136,
    melody: phrase,
    bass: bassline,
    pads,
    presets: {
      jp8000: { bass: 6, lead: 30, bassDb: -14.8, leadDb: -17.8 },
      // Big & Dark, Bread'n Butter
      "jp8000-free": { bass: 121, lead: 87, bassDb: -22.4, leadDb: -19.1 },
      // BS Fat Saws, PL Detuned Keys
      "virus-b": { bass: 121, lead: 3, bassDb: -13.2, leadDb: -20.2, bassShift: 12, leadShift: 12 },
      // SmoothBs, Calliope
      "virus-b-free": { bass: 100, lead: 24, bassDb: -23.6, leadDb: -17.3 }
      // BS SawUni, PD SoftSaw
    }
  },
  {
    id: "ode-to-joy",
    title: "Ode to Joy",
    style: "Trance \xB7 after Beethoven",
    key: "G major",
    bpm: 138,
    // The theme's first four bars in eighths, so its I-V-I-V harmony falls on half bars (here G, D, Em, D).
    melody: [
      71,
      0,
      71,
      0,
      72,
      0,
      74,
      0,
      74,
      0,
      72,
      0,
      71,
      0,
      69,
      0,
      67,
      0,
      67,
      0,
      69,
      0,
      71,
      0,
      71,
      0,
      0,
      69,
      69,
      0,
      0,
      0
    ],
    bass: offbeat([55, 50, 52, 50]),
    pads: halves([
      [55, 59, 62],
      [54, 57, 62],
      [52, 55, 59],
      [54, 57, 62]
    ]),
    presets: {
      jp8000: { bass: 4, lead: 39, bassDb: -13.4, leadDb: -20.4 },
      // Juno Sub Bass, Euro SAW
      "jp8000-free": { bass: 51, lead: 65, bassDb: -14.7, leadDb: -23.7, bassShift: -12 },
      // BS Sub Sine, PL SSaw Pluck
      "virus-b": { bass: 121, lead: 39, bassDb: -15.9, leadDb: -6.9, bassShift: 12, leadShift: 12 },
      // SmoothBs, Rough
      "virus-b-free": { bass: 89, lead: 34, bassDb: -25.4, leadDb: -20.8 }
      // BS Sub, PD HiStrng
    }
  },
  {
    id: "polar-signal",
    title: "Polar Signal",
    style: "Trance",
    key: "A minor",
    bpm: 138,
    melody: [
      76,
      0,
      74,
      76,
      0,
      72,
      0,
      69,
      72,
      0,
      72,
      69,
      0,
      65,
      0,
      69,
      72,
      0,
      76,
      79,
      0,
      76,
      0,
      72,
      74,
      0,
      71,
      74,
      0,
      79,
      0,
      76
    ],
    bass: offbeat([57, 53, 48, 55]),
    pads: halves([
      [57, 60, 64],
      [53, 57, 60],
      [52, 55, 60],
      [55, 59, 62]
    ]),
    presets: {
      // Not Sup-Jup Lead (60): its mono switch is on, so the split's pad chords would steal the melody's voice.
      jp8000: { bass: 19, lead: 38, bassDb: -18.2, leadDb: -17.3 },
      // JP-303, Waspy Synth
      "jp8000-free": { bass: 52, lead: 66, bassDb: -24.6, leadDb: -23.6, bassShift: -12 },
      // BS Acid, PL Trance Pluck
      "virus-b": { bass: 107, lead: 110, bassDb: -23.4, leadDb: -15.5, leadShift: 12 },
      // Hybrid, Anabolic
      "virus-b-free": { bass: 107, lead: 61, bassDb: -24.6, leadDb: -18.8 }
      // BS Ladder, LD SawUni
    }
  },
  {
    id: "mountain-king",
    title: "In the Hall of the Mountain King",
    style: "Eurodance \xB7 after Grieg",
    key: "B minor",
    bpm: 132,
    // The theme's opening two bars in eighths: the B minor run, then the chromatic E♯-C♯ and E-C answers.
    melody: [
      71,
      0,
      73,
      0,
      74,
      0,
      76,
      0,
      78,
      0,
      74,
      0,
      78,
      0,
      0,
      0,
      77,
      0,
      73,
      0,
      77,
      0,
      0,
      0,
      76,
      0,
      72,
      0,
      76,
      0,
      0,
      0
    ],
    bass: octaves([47, 47, 49, 48]),
    pads: halves([
      [59, 62, 66],
      [59, 62, 66],
      [61, 65, 68],
      [60, 64, 67]
    ]),
    presets: {
      jp8000: { bass: 10, lead: 46, bassDb: -17.2, leadDb: -18.5 },
      // Juice Bass, Rave 5th
      "jp8000-free": { bass: 58, lead: 86, bassDb: -16.5, leadDb: -24.7, bassShift: -12 },
      // BS Pluck Bass, PL Chord Hit
      "virus-b": { bass: 9, lead: 65, bassDb: -14.3, leadDb: -13.7, bassShift: 12, leadShift: 12 },
      // Bassic, Prodigy (the user's choice)
      "virus-b-free": { bass: 92, lead: 87, bassDb: -25.7, leadDb: -21 }
      // BS Pluck, LD Stab
    }
  },
  {
    id: "midnight-ferry",
    title: "Midnight Ferry",
    style: "Eurodance",
    key: "C minor",
    bpm: 134,
    melody: [
      72,
      0,
      75,
      72,
      0,
      67,
      70,
      0,
      72,
      0,
      75,
      72,
      0,
      68,
      72,
      0,
      70,
      0,
      75,
      70,
      0,
      67,
      70,
      0,
      74,
      0,
      77,
      74,
      0,
      70,
      72,
      74
    ],
    bass: octaves([48, 44, 51, 46]),
    pads: halves([
      [55, 60, 63],
      [56, 60, 63],
      [55, 58, 63],
      [53, 58, 62]
    ]),
    presets: {
      jp8000: { bass: 14, lead: 49, bassDb: -13.1, leadDb: -21.1 },
      // Hard Core Bass, Wurly Piano 1
      "jp8000-free": { bass: 122, lead: 125, bassDb: -20.7, leadDb: -21.6, bassShift: -12 },
      // BS Electro, PL Bright Keys
      "virus-b": { bass: 7, lead: 92, bassDb: -15.1, leadDb: -23.4, bassShift: 12 },
      // Uprite, Hover
      "virus-b-free": { bass: 128, lead: 7, bassDb: -27.1, leadDb: -21.9 }
      // BS Analog, PD Strings
    }
  }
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
function score(sampleRate, bpm, velocity, firstFrame, part = "melody", song2 = songs[0], shift = 0) {
  if (!Number.isInteger(sampleRate) || sampleRate < 8e3 || !Number.isFinite(bpm) || bpm < 60 || bpm > 200 || !Number.isInteger(velocity) || velocity < 1 || velocity > 127 || !Number.isSafeInteger(firstFrame) || firstFrame < 0 || !parts.includes(part) || !songs.includes(song2) || !Number.isInteger(shift) || Math.abs(shift) > 24)
    throw new RangeError("Invalid phrase settings");
  const step = sampleRate * 60 / bpm / 4;
  const events = [];
  const play = (i, note, gate2, level) => {
    const accent = i % 4 === 0 ? 1 : 0.84;
    events.push(
      {
        frame: firstFrame + Math.round(i * step),
        bytes: Uint8Array.of(144, note + shift, Math.max(1, Math.round(velocity * accent * level)))
      },
      {
        frame: firstFrame + Math.round((i + gate2) * step),
        bytes: Uint8Array.of(128, note + shift, 0)
      }
    );
  };
  (part === "bass" ? song2.bass : song2.melody).forEach((note, i) => {
    if (note) play(i, note, part === "bass" ? 1.5 : 0.76, 1);
  });
  if (part === "lead")
    for (const [at, chord] of song2.pads) for (const note of chord) play(at, note, 7.9, 0.7);
  events.sort((a, b) => a.frame - b.frame || a.bytes[0] - b.bytes[0]);
  return { events, step, frames: Math.round(song2.melody.length * step) };
}
function wav(left, right, sampleRate, gain) {
  if (left.length !== right.length || !Number.isSafeInteger(sampleRate) || sampleRate <= 0 || !Number.isFinite(gain) || gain < 0 || left.length > (4294967295 - 36) / 4)
    throw new RangeError("Invalid PCM");
  const bytes = new ArrayBuffer(44 + left.length * 4);
  const view = new DataView(bytes);
  const tag = (offset, value) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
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
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, pcm(left[i]), true);
    view.setInt16(46 + i * 4, pcm(right[i]), true);
  }
  return bytes;
}

// demo/app.ts
var shadcn2 = globalThis.df$.shadcn;
var el = (id) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node;
};
var input = (id) => el(id);
var button = (id) => el(id);
var select = (id) => el(id);
var say = (id, value) => {
  if (el(id).textContent !== value) df$3(el(id)).text(value);
};
var errorText = (error) => error instanceof Error ? error.message : String(error);
var assetBase = new URL("../dist/", location.href);
var model = () => select("model").value;
var execution = (of = model()) => of === "jp8000" && select("jp-timing").value === "desktop-jit" ? "desktop-jit" : "jit";
var modelName = (of) => of === "jp8000" ? "JL8000" : "Virus B";
var noteSources = /* @__PURE__ */ new Map();
var baseMin = 24;
var baseMax = 84;
var base = 60;
var firmware;
var filename = "";
var images = /* @__PURE__ */ new Map();
var loaded = /* @__PURE__ */ new Map();
var FREE_LABEL = "Free firmware (bundled)";
var FREE_FIRMWARE = { jp8000: "jp8000-free.bin", "virus-b": "vaccine-b-free.bin" };
var phase = "empty";
var generation = 0;
var live;
var rack = [];
var rackLayer = [];
var rackModel = [];
var busy;
var boot;
var audio2;
var volume;
var layerGains = [];
var analyser;
var exportJobs = [];
var sequence;
var highlighted = -1;
var midi;
var midiLed = 0;
var song = songs[0];
var trace = new Float32Array(512);
var layers = [0, 1];
var suffix = (layer) => layer ? "-2" : "";
var split = () => input("mode-split").checked;
var splitPoint = () => Number(input("split").value);
var programOf = (layer) => Number(select(`program${suffix(layer)}`).value);
var programs = () => images.get(model())?.programs ?? [];
var amp = layers.map(() => ({ attack: 0, decay: 0, sustain: 127, release: 0 }));
var envelope = (layer) => el(`env${suffix(layer)}`);
var gateOpen = [false, false];
var db = (value) => 10 ** (value / 20);
shadcn2.knob.format("digits", (value) => String(Math.round(value)).padStart(3, "0"));
shadcn2.knob.format("db", (value) => `${value < 0 ? "\u2212" : ""}${Math.abs(Math.round(value))} dB`);
shadcn2.knob.format("note", (value) => noteName(Math.round(value)));
var knob = (id, value) => shadcn2.knob.value(input(id), value);
var onKnob = (id, handler) => input(id).closest(".knob").addEventListener("knob-change", (event) => {
  const { value, committed } = event.detail;
  handler(value, committed);
});
function state(next, detail) {
  phase = next;
  const active2 = phase === "live";
  const busy2 = phase === "booting" || phase === "reading";
  const supported = window.isSecureContext && window.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined" && typeof AudioWorkletNode !== "undefined";
  const titles = {
    empty: "Load firmware",
    ready: "Firmware selected",
    reading: "Reading local file",
    booting: "Starting instrument",
    live: "Instrument ready",
    error: "Instrument attention"
  };
  say("connection-title", titles[next]);
  el("status-led").dataset.state = next;
  say(
    "status",
    !supported ? "Live audio requires localhost or HTTPS with cross-origin isolation headers." : detail ?? (filename ? filename : `Loading the bundled free ${modelName(model())} firmware\u2026`)
  );
  const fixed2 = active2 || busy2;
  select("model").disabled = fixed2;
  select("lookahead").disabled = fixed2;
  select("rack").disabled = busy2 || split();
  for (const radio of ["mode-single", "mode-split"]) input(radio).disabled = busy2;
  select("song").disabled = busy2;
  el("jp-timing-control").hidden = !plan().some((m) => m.model === "jp8000");
  select("jp-timing").disabled = fixed2 || exportJobs.length > 0;
  button("browse").disabled = fixed2;
  select("firmware-source").disabled = busy2;
  button("power").disabled = !supported || !firmware || phase === "reading";
  say(
    "power-label",
    active2 ? "Power off" : phase === "booting" ? "Cancel start" : "Start audio"
  );
  button("export").disabled = !firmware || phase === "reading" || phase === "booting";
  button("phrase-play").disabled = !active2;
  el("best-of").hidden = model() !== "jp8000";
  button("best-of-play").disabled = !active2 || !freeImage() || !bestOf;
  if (!active2 && !bestOfError) say("best-of-status", freeImage() ? "Start audio to play the best-of." : "");
  button("panic").disabled = !active2;
  input("modulation").disabled = !active2;
  layerControls();
  for (const key of el("keys").querySelectorAll("button"))
    key.disabled = !active2;
  say(
    "scope-state",
    active2 ? "Live" : phase === "booting" ? "Booting" : "Standby"
  );
  say(
    "rate",
    active2 && audio2 ? `${(audio2.sampleRate / 1e3).toFixed(1)} kHz` : "\u2014 kHz"
  );
  if (!active2) {
    say("level", "\u2212\u221E dBFS");
    say("runtime-summary", phase === "booting" ? "Starting" : "Offline");
    drawScope();
    updateStats();
  }
}
function layerControls() {
  const active2 = phase === "live", busy2 = phase === "booting" || phase === "reading";
  el("layers").dataset.mode = split() ? "split" : "single";
  for (const id of ["layer-model", "layer-model-2"]) say(id, modelName(model()));
  for (const layer of layers) {
    const on = layer === 0 || split(), s = suffix(layer), program = programOf(layer), playing2 = active2 && on && (layer === 0 || rackLayer.includes(1)), choosable = on && !busy2 && images.has(model());
    select(`program${s}`).disabled = !choosable;
    button(`program-down${s}`).disabled = !choosable || program === 1;
    button(`program-up${s}`).disabled = !choosable || program === 128;
    input(`layer-level${s}`).disabled = !on;
    const env = envelope(layer);
    const disabled = env.getAttribute("aria-disabled") === "true";
    if (disabled === playing2) env.api?.setState(playing2 ? "default" : "disabled");
    if (!on && gateOpen[layer]) gate(layer, false);
  }
  const note = noteName(splitPoint());
  say("layer-1-role", split() ? `Bass \xB7 below ${note}` : "Whole keyboard");
  say("layer-2-role", split() ? `Lead \xB7 ${note} and up` : "Off \xB7 choose Split");
  el("bass-steps").hidden = !split();
}
function showProgram(layer) {
  fillPrograms(layer);
  const program = programs()[programOf(layer) - 1];
  if (!program) return;
  if (!live || applied[layer] !== programOf(layer)) amp[layer] = { ...program.amp };
  shadcn2.envelope.params(envelope(layer), adsr(model(), amp[layer]));
}
function fillPrograms(layer) {
  const list = select(`program${suffix(layer)}`), table = programs(), current2 = list.value || "1";
  const labels = Array.from(
    { length: 128 },
    (_, i) => `${String(i + 1).padStart(3, "0")}${table[i]?.name ? ` ${table[i].name}` : ""}`
  );
  if (labels.every((label, i) => list.options[i]?.text === label)) return;
  list.replaceChildren(...labels.map((label, i) => new Option(label, String(i + 1))));
  list.value = current2;
}
async function selectFile(file) {
  if (!file || phase === "live" || phase === "booting") return;
  stopExport();
  const version = ++generation;
  state("reading", file.name);
  try {
    const bytes = await readFirmware(file);
    const { describeFirmware: describeFirmware2, FREE_JP8000_SHA256: FREE_JP8000_SHA2562, FREE_VIRUS_B_SHA256: FREE_VIRUS_B_SHA2562 } = await Promise.resolve().then(() => (init_firmware_host(), firmware_host_exports));
    const { model: listed, variant, sha256 } = await describeFirmware2(bytes);
    if (version !== generation) return;
    const detected = listed ?? model();
    if (model() !== detected) {
      select("model").value = detected;
      resetControls();
    }
    const free = sha256 === FREE_JP8000_SHA2562 || sha256 === FREE_VIRUS_B_SHA2562;
    addImage(detected, listed ? file.name : `${file.name} (unverified)`, bytes, file.name, free, !!listed);
    state(
      "ready",
      listed ? `${file.name} \xB7 ${variant} \xB7 Local memory` : `${file.name} \xB7 unverified ${modelName(detected)} image, no listed release \xB7 Local memory`
    );
  } catch (error) {
    if (version !== generation) return;
    firmware = void 0;
    filename = "";
    state("error", errorText(error));
  }
}
function addImage(of, label, bytes, name, free, verified) {
  if (!loaded.has(of)) loaded.set(of, /* @__PURE__ */ new Map());
  loaded.get(of).set(label, { bytes, filename: name, programs: readPrograms(of, bytes), free, verified });
  useImage(of, label);
}
function useImage(of, label) {
  const image = loaded.get(of)?.get(label);
  if (!image) return;
  images.set(of, image);
  firmwareOptions();
  if (of === model()) {
    firmware = image.bytes;
    filename = image.filename;
    loadPresets();
  }
  rackInfo();
}
function firmwareOptions() {
  const choices = loaded.get(model()) ?? /* @__PURE__ */ new Map();
  const list = select("firmware-source");
  list.replaceChildren(...[...choices.keys()].map((label) => new Option(label, label)));
  const current2 = [...choices].find(([, image]) => image === images.get(model()));
  if (current2) list.value = current2[0];
  el("firmware-source-control").hidden = choices.size === 0;
}
async function loadFreeFirmware() {
  const version = generation;
  state("reading", FREE_LABEL);
  try {
    const { describeFirmware: describeFirmware2, FREE_JP8000_SHA256: FREE_JP8000_SHA2562, FREE_VIRUS_B_SHA256: FREE_VIRUS_B_SHA2562 } = await Promise.resolve().then(() => (init_firmware_host(), firmware_host_exports));
    const hashes = { jp8000: FREE_JP8000_SHA2562, "virus-b": FREE_VIRUS_B_SHA2562 };
    await Promise.all(
      Object.keys(FREE_FIRMWARE).map(async (of) => {
        const response = await fetch(new URL(`../firmware/${FREE_FIRMWARE[of]}`, location.href));
        if (!response.ok) throw new Error(`Could not load the free ${modelName(of)} firmware (${response.status})`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const { model: listed, sha256 } = await describeFirmware2(bytes);
        if (listed !== of || sha256 !== hashes[of])
          throw new Error(`The bundled free ${modelName(of)} firmware is not the listed release.`);
        const image = { bytes, filename: FREE_FIRMWARE[of], programs: readPrograms(of, bytes), free: true, verified: true };
        loaded.set(of, new Map([[FREE_LABEL, image], ...loaded.get(of) ?? []]));
        if (!images.has(of)) useImage(of, FREE_LABEL);
        else firmwareOptions();
      })
    );
    if (version === generation)
      state(
        firmware ? "ready" : "empty",
        images.get(model()) === loaded.get(model())?.get(FREE_LABEL) ? `${FREE_LABEL} \xB7 GPL-3.0-or-later \xB7 512 KiB` : void 0
      );
  } catch (error) {
    if (version === generation) state("error", errorText(error));
  }
}
var bestOf;
var bestOfError = false;
var showcase;
var playing;
var freeImage = () => loaded.get("jp8000")?.get(FREE_LABEL);
var takes = () => [...bestOf?.songs ?? [], ...bestOf?.patterns ?? []];
var chosenTake = () => takes().find((take) => take.id === select("best-of-take").value);
async function loadBestOf() {
  try {
    const response = await fetch(new URL("best-of.json", location.href));
    if (!response.ok) throw new Error(`Could not load the best-of (${response.status})`);
    bestOf = await response.json();
    const group = (label, list) => {
      const node = document.createElement("optgroup");
      node.label = label;
      node.append(...list.map((take) => new Option(take.name, take.id)));
      return node;
    };
    select("best-of-take").replaceChildren(
      group("Demo songs", bestOf.songs),
      ...Object.entries(categories).map(([key, label]) => group(label, bestOf.patterns.filter((take) => take.category === key))).filter((node) => node.children.length)
    );
    showTake();
  } catch (error) {
    bestOfError = true;
    say("best-of-status", errorText(error));
  }
  state(phase);
}
function showTake() {
  const take = chosenTake();
  say("best-of-info", take ? describeTake(take) : "");
}
async function playBestOf() {
  if (playing) {
    stopBestOf("Stopped.");
    return;
  }
  const take = chosenTake(), image = freeImage(), ctx = audio2, out = volume, version = generation;
  if (!take || !image || !ctx || !out) return;
  try {
    if (!showcase) {
      button("best-of-play").disabled = true;
      say("best-of-status", "Starting the free firmware for the best-of\u2026");
      const { VaSynth: Instrument } = await Promise.resolve().then(() => (init_firmware_host(), firmware_host_exports));
      const synth2 = await Instrument.open({
        model: "jp8000",
        firmware: image.bytes.slice(),
        context: ctx,
        latencyFrames: Number(select("lookahead").value),
        assetBase,
        mode: execution("jp8000")
      });
      if (version !== generation || audio2 !== ctx) {
        await synth2.close();
        return;
      }
      const gain2 = ctx.createGain();
      gain2.connect(out);
      synth2.output.connect(gain2);
      showcase = { synth: synth2, gain: gain2, ready: synth2.stats().frame + Math.round(BOOT * ctx.sampleRate) };
    }
    const { synth, gain, ready } = showcase;
    const start = Math.max(synth.stats().frame + Math.ceil(ctx.sampleRate * 0.12), ready);
    gain.gain.setValueAtTime(db(take.gainDb), ctx.currentTime);
    await synth.schedule(takeEvents(take, start, ctx.sampleRate));
    playing = { take, end: takeEnd(take, start, ctx.sampleRate) };
    say("best-of-play", "\u25A0\u3000Stop");
    say("best-of-status", `Playing ${take.name} \xB7 ${describeTake(take)}`);
  } catch (error) {
    say("best-of-status", errorText(error));
  } finally {
    button("best-of-play").disabled = phase !== "live";
  }
}
function stopBestOf(message) {
  playing = void 0;
  say("best-of-play", "\u25B6\u3000Play");
  say("best-of-status", message);
  const synth = showcase?.synth;
  if (synth)
    void Promise.all([synth.clear(), ...Array.from({ length: 16 }, (_, c) => synth.send(Uint8Array.of(176 | c, 120, 0)))]).catch(
      (error) => say("best-of-status", errorText(error))
    );
}
function plan() {
  if (split()) return layers.map((layer) => ({ model: model(), layer }));
  return rackModels().map((of) => ({ model: of, layer: 0 }));
}
async function power() {
  if (phase === "booting" || phase === "live") {
    await shutdown();
    return;
  }
  if (!firmware) return;
  const version = ++generation;
  state("booting", `${filename} \xB7 Booting firmware in the audio worker\u2026`);
  void enableMidi();
  let candidate;
  let modules = [];
  let ctx;
  const planned = plan();
  try {
    ctx = new AudioContext({ latencyHint: "interactive" });
    audio2 = ctx;
    await ctx.resume();
    if (version !== generation) return;
    const controller = new AbortController();
    boot = controller;
    const { VaSynth: Instrument } = await Promise.resolve().then(() => (init_firmware_host(), firmware_host_exports));
    if (version !== generation) return;
    const opened = await Promise.allSettled(
      planned.map(
        ({ model: of }) => Instrument.open({
          model: of,
          firmware: images.get(of).bytes.slice(),
          allowUnverifiedFirmware: !images.get(of).verified,
          context: ctx,
          latencyFrames: Number(select("lookahead").value),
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
    layerGains = layers.map((layer) => {
      const node = ctx.createGain();
      node.gain.value = db(Number(input(`layer-level${suffix(layer)}`).value));
      node.connect(volume);
      return node;
    });
    for (const [i, module] of modules.entries()) {
      const { model: of, layer } = planned[i];
      module.output.connect(layerGains[layer]);
      await module.send(Uint8Array.of(192, programOf(layer) - 1));
      await module.send(Uint8Array.of(176, 1, Number(input("modulation").value)));
      const at = module.stats().frame + Math.ceil(ctx.sampleRate * 0.12);
      await module.schedule(edits(layer, of).map((bytes, n) => ({ frame: at + 480 * (n + 1), bytes })));
    }
    if (version !== generation) {
      await Promise.all(modules.map((m) => m.close().catch(() => void 0)));
      candidate = void 0;
      return;
    }
    rack = modules;
    applied = layers.map(programOf);
    rackLayer = planned.map((p) => p.layer);
    rackModel = planned.map((p) => p.model);
    busy = void 0;
    live = candidate;
    ctx.onstatechange = () => {
      if (audio2 === ctx && ctx?.state !== "running") quiet();
    };
    state(
      "live",
      split() ? `${modelName(model())} \xB7 bass below ${noteName(splitPoint())} \xB7 lead above \xB7 MIDI channel 1` : `${filename} \xB7 MIDI channel 1`
    );
    requestAnimationFrame(paint2);
  } catch (error) {
    await Promise.all(modules.map((m) => m.close().catch(() => void 0)));
    if (version !== generation) return;
    boot = void 0;
    await ctx?.close().catch(() => void 0);
    audio2 = void 0;
    analyser = void 0;
    volume = void 0;
    layerGains = [];
    live = void 0;
    rack = [];
    state("error", errorText(error));
  }
}
async function shutdown() {
  ++generation;
  boot?.abort();
  boot = void 0;
  const modules = [...rack, ...showcase ? [showcase.synth] : []], ctx = audio2;
  showcase = void 0;
  playing = void 0;
  say("best-of-play", "\u25B6\u3000Play");
  live = void 0;
  rack = [];
  rackLayer = [];
  rackModel = [];
  applied = [0, 0];
  audio2 = void 0;
  analyser = void 0;
  volume = void 0;
  layerGains = [];
  noteSources.clear();
  held.clear();
  for (const layer of layers) gate(layer, false);
  lightKeys();
  endSequence();
  stopExport();
  if (ctx) ctx.onstatechange = null;
  state(firmware ? "ready" : "empty");
  await Promise.all(modules.map((m) => m.close().catch(() => void 0)));
  if (ctx && ctx.state !== "closed") await ctx.close().catch(() => void 0);
}
function send(bytes, layer, of) {
  const modules = rack;
  modules.forEach((synth, i) => {
    if (layer !== void 0 && rackLayer[i] !== layer || of !== void 0 && rackModel[i] !== of) return;
    void synth.send(bytes).catch((error) => {
      if (modules === rack) say("phrase-status", errorText(error));
    });
  });
}
function edits(layer, of) {
  const program = programs()[programOf(layer) - 1];
  if (!program || of !== model()) return [];
  return Object.keys(amp[layer]).filter((stage) => amp[layer][stage] !== program.amp[stage]).map((stage) => ampEdit(of, stage, amp[layer][stage]));
}
function rackModels() {
  const loaded2 = [model(), ...[...images.keys()].filter((m) => m !== model())];
  return Array.from({ length: Number(select("rack").value) }, (_, i) => loaded2[i % loaded2.length]);
}
function rackInfo() {
  if (split()) {
    say("rack-info", `Split \xB7 ${modelName(model())} bass + lead \xB7 2 render threads`);
    return;
  }
  const counts = /* @__PURE__ */ new Map();
  if (images.has(model())) for (const m of rackModels()) counts.set(m, (counts.get(m) ?? 0) + 1);
  say(
    "rack-info",
    [...counts].map(([m, n]) => `${modelName(m)} \xD7${n}`).join(" \xB7 ") + (counts.size ? ` \xB7 ${[...counts.values()].reduce((a, b) => a + b)} render threads` : "")
  );
}
function masterGain() {
  return 10 ** (Number(input("gain").value) / 20) / Math.sqrt(plan().length);
}
function setProgram(layer, value) {
  fillPrograms(layer);
  select(`program${suffix(layer)}`).value = String(Math.max(1, Math.min(128, Math.round(value))));
  applyProgram(layer);
}
var applied = [0, 0];
function applyProgram(layer) {
  const program = programOf(layer);
  showProgram(layer);
  layerControls();
  if (!live || applied[layer] === program) return;
  applied[layer] = program;
  send(Uint8Array.of(192, program - 1), layer);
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
  morph2(el("keys"), keys2.join(""));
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
var held = /* @__PURE__ */ new Map();
function press(source, note, velocity = Number(input("velocity").value)) {
  if (!live || noteSources.get(source) === note) return;
  release(source);
  const already = [...noteSources.values()].includes(note);
  noteSources.set(source, note);
  if (!already) {
    const layer = split() ? layerOf(note, splitPoint()) : 0;
    held.set(note, layer);
    send(Uint8Array.of(144, note, velocity), layer);
    gate(layer, true);
  }
  lightKeys();
}
function release(source) {
  const note = noteSources.get(source);
  if (note === void 0) return;
  noteSources.delete(source);
  if (![...noteSources.values()].includes(note)) {
    const layer = held.get(note) ?? 0;
    held.delete(note);
    send(Uint8Array.of(128, note, 0), layer);
    if (![...held.values()].includes(layer)) gate(layer, false);
  }
  lightKeys();
}
function gate(layer, open2) {
  if (gateOpen[layer] === open2) return;
  gateOpen[layer] = open2;
  if (open2) shadcn2.envelope.noteOn(envelope(layer));
  else shadcn2.envelope.noteOff(envelope(layer));
}
function lightKeys() {
  const notes = new Set(noteSources.values());
  const lower2 = split() ? splitPoint() : -1;
  for (const key of el("keys").querySelectorAll("[data-note]")) {
    const n = Number(key.dataset.note);
    const active2 = notes.has(n);
    if (active2 !== key.hasAttribute("data-active")) {
      key.toggleAttribute("data-active", active2);
      key.setAttribute("aria-pressed", String(active2));
    }
    if (n < lower2 !== key.hasAttribute("data-lower")) key.toggleAttribute("data-lower", n < lower2);
    if (n === lower2 !== key.hasAttribute("data-split")) key.toggleAttribute("data-split", n === lower2);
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
  held.clear();
  for (const layer of layers) gate(layer, false);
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
async function enableMidi() {
  const choice = select("midi-input");
  if (midi) return;
  if (!("requestMIDIAccess" in navigator)) {
    morph2(choice, '<option value="">No Web MIDI in this browser</option>');
    return;
  }
  try {
    midi = await navigator.requestMIDIAccess();
    midi.onstatechange = listInputs;
    listInputs();
  } catch (error) {
    morph2(choice, `<option value="">MIDI not allowed</option>`);
    choice.title = errorText(error);
  }
}
function listInputs() {
  if (!midi) return;
  const choice = select("midi-input"), previous = choice.value;
  const inputs = [...midi.inputs.values()].filter((port) => port.state === "connected");
  const escape = (text2) => text2.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  morph2(
    choice,
    inputs.length ? `<option value="">All inputs</option>${inputs.map((port) => `<option value="${escape(port.id)}">${escape(port.name || port.id)}</option>`).join("")}` : '<option value="">No MIDI inputs</option>'
  );
  choice.value = inputs.some((port) => port.id === previous) ? previous : "";
  choice.disabled = !inputs.length;
  for (const port of midi.inputs.values()) port.onmidimessage = (event) => onMidi(port, event);
}
function onMidi(port, event) {
  const wanted = select("midi-input").value;
  if (!live || !event.data || wanted && port.id !== wanted) return;
  const message = fromInput(event.data, Number(select("midi-channel").value));
  if (!message) return;
  el("midi-led").dataset.on = "";
  clearTimeout(midiLed);
  midiLed = window.setTimeout(() => el("midi-led").removeAttribute("data-on"), 120);
  const [status, data1, data2] = message;
  if (status === 144) press(`midi:${data1}`, data1, data2);
  else if (status === 128) release(`midi:${data1}`);
  else if (status === 176 && data1 === 1) knob("modulation", data2);
  else if (status === 192) {
    if (!split()) setProgram(0, data1 + 1);
  } else send(message);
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
  for (const row of ["steps", "bass-steps"])
    for (const step of el(row).children) step.removeAttribute("data-current");
  say("phrase-play", "\u25B6\u3000Play phrase");
}
var partOf = (layer) => !split() ? "melody" : layer ? "lead" : "bass";
function presetOf(of) {
  return of.presets[images.get(model())?.free ? `${model()}-free` : model()];
}
var shiftOf = (of, part) => {
  const preset = presetOf(of);
  return (part === "bass" ? preset.bassShift : preset.leadShift) ?? 0;
};
async function playPhrase() {
  if (sequence) {
    quiet();
    say("phrase-status", "Stopped.");
    return;
  }
  const synth = live, modules = rack;
  if (!audio2 || !synth) return;
  try {
    const bpm = tempo();
    const lead = Math.ceil(audio2.sampleRate * 0.12);
    const plans = modules.map(
      (m, i) => score(
        audio2.sampleRate,
        bpm,
        Number(input("velocity").value),
        m.stats().frame + lead,
        partOf(rackLayer[i]),
        song,
        shiftOf(song, partOf(rackLayer[i]))
      )
    );
    const start = synth.stats().frame + lead, pattern = plans[0];
    sequence = { start, step: pattern.step, end: start + pattern.frames };
    say("phrase-play", "\u25A0\u3000Stop phrase");
    await Promise.all(modules.map((m, i) => m.schedule(plans[i].events)));
    if (synth === live && sequence)
      say(
        "phrase-status",
        split() ? `Playing two bars \xB7 bass and lead \xB7 ${song.key} \xB7 ${bpm} BPM` : `Playing two bars \xB7 ${song.key} \xB7 ${bpm} BPM`
      );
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
  for (let i = 0; i < 9; i++) {
    const x = i * width / 8;
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let i = 1; i <= 3; i++) {
    const y = i * height / 4;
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
  for (let i = 0; i < trace.length; i++) {
    const sample = trace[i];
    peak = Math.max(peak, Math.abs(sample));
    const x = i / (trace.length - 1) * width, y = height * (0.5 - sample * 0.46);
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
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
  morph2(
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
function paint2(timestamp) {
  if (!live) return;
  const failed = [...rack, ...showcase ? [showcase.synth] : []].find((m) => m.failure);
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
  if (playing && showcase) {
    const stats = showcase.synth.stats();
    if (stats.frame - stats.bufferedFrames >= playing.end) stopBestOf(`${playing.take.name} complete.`);
  }
  if (sequence) {
    const stats = live.stats(), audible = stats.frame - stats.bufferedFrames;
    const step = Math.floor((audible - sequence.start) / sequence.step);
    if (audible >= sequence.end) {
      endSequence();
      say("phrase-status", "Phrase complete.");
    } else if (step >= 0 && step !== highlighted) {
      for (const row of ["steps", "bass-steps"]) {
        el(row).children[highlighted]?.removeAttribute("data-current");
        el(row).children[step]?.setAttribute("data-current", "");
      }
      highlighted = step;
      const seconds2 = sequence.step / (audio2?.sampleRate ?? 48e3);
      if (split()) {
        if (song.bass[step]) shadcn2.envelope.trigger(envelope(0), 1.5 * seconds2);
        if (song.melody[step]) shadcn2.envelope.trigger(envelope(1), 0.76 * seconds2);
      } else if (song.melody[step]) shadcn2.envelope.trigger(envelope(0), 0.76 * seconds2);
    }
  }
  requestAnimationFrame(paint2);
}
function stopExport() {
  if (!exportJobs.length) return;
  for (const job of exportJobs) job.terminate();
  exportJobs = [];
  say("export", "Export WAV");
  select("jp-timing").disabled = phase === "live" || phase === "booting";
}
function exportWav() {
  if (exportJobs.length) {
    stopExport();
    say("phrase-status", "Export cancelled.");
    return;
  }
  if (!firmware) return;
  try {
    const bpm = tempo(), chosen = song, modules = plan(), gain = masterGain();
    const parts2 = [], progress = modules.map(() => 0);
    select("jp-timing").disabled = true;
    say("export", "Cancel export");
    say("phrase-status", "Opening the offline engine\u2026");
    const jobs = modules.map(({ model: of, layer }, index) => {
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
          say("phrase-status", `Rendering ${Math.round(progress.reduce((a, b) => a + b) / modules.length * 100)}%`);
          return;
        }
        parts2[index] = { left: new Float32Array(data.left), right: new Float32Array(data.right) };
        if (parts2.filter(Boolean).length < modules.length) return;
        const length = Math.max(...parts2.map((p) => p.left.length)), left = new Float32Array(length), right = new Float32Array(length);
        parts2.forEach((part, i) => {
          const level = db(Number(input(`layer-level${suffix(modules[i].layer)}`).value));
          for (let n = 0; n < part.left.length; n++) {
            left[n] += part.left[n] * level;
            right[n] += part.right[n] * level;
          }
        });
        const url = URL.createObjectURL(new Blob([wav(left, right, 48e3, gain)], { type: "audio/wav" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `${chosen.id}-${split() ? "split" : modules.length > 1 ? "rack" : model()}-${bpm}bpm.wav`;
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
          allowUnverified: !images.get(of).verified,
          assetBase: assetBase.href,
          sampleRate: 48e3,
          bpm,
          velocity: Number(input("velocity").value),
          program: programOf(layer),
          modulation: Number(input("modulation").value),
          part: partOf(layer),
          song: chosen.id,
          shift: shiftOf(chosen, partOf(layer)),
          edits: edits(layer, of)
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
function changeMode() {
  loadPresets();
  if (split()) centerKeyboard();
  else {
    base = 60;
    renderKeyboard();
  }
  rackInfo();
  state(phase);
}
function loadPresets() {
  const preset = presetOf(song);
  if (split()) {
    setProgram(0, preset.bass);
    setProgram(1, preset.lead);
    splitLevels(preset).forEach((level, layer) => knob(`layer-level${suffix(layer)}`, level));
  } else {
    setProgram(0, preset.lead);
    knob("layer-level", 0);
  }
  showProgram(1);
}
function chooseSong(id) {
  song = songs.find((s) => s.id === id) ?? songs[0];
  if (sequence) {
    quiet();
    say("phrase-status", "Stopped.");
  }
  input("tempo").value = String(song.bpm);
  say("song-info", `${song.style} \xB7 ${song.key}`);
  el("steps").setAttribute("aria-label", `Two-bar ${song.key} test phrase in sixteenth notes`);
  stepRow("steps", song.melody);
  stepRow("bass-steps", song.bass);
  if (images.has(model())) loadPresets();
}
function centerKeyboard() {
  base = Math.max(baseMin, Math.min(baseMax, 12 * Math.floor(splitPoint() / 12) - 12));
  renderKeyboard();
}
for (const [id, handler] of Object.entries({
  browse: () => input("firmware").click(),
  power,
  "best-of-play": playBestOf,
  export: exportWav,
  panic: quiet,
  "phrase-play": playPhrase,
  "program-up": () => setProgram(0, programOf(0) + 1),
  "program-down": () => setProgram(0, programOf(0) - 1),
  "program-up-2": () => setProgram(1, programOf(1) + 1),
  "program-down-2": () => setProgram(1, programOf(1) - 1),
  "oct-up": () => octave(1),
  "oct-down": () => octave(-1)
}))
  df$3(button(id)).on("click", () => {
    void handler();
  });
input("firmware").addEventListener("change", () => {
  const file = input("firmware").files?.[0];
  input("firmware").value = "";
  void selectFile(file);
});
function resetControls() {
  loadPresets();
  knob("modulation", 0);
  say(
    "model-info",
    model() === "jp8000" ? "Original vendor / JE-8086" : "Access / Osirus"
  );
}
select("model").addEventListener("change", () => {
  ++generation;
  stopExport();
  const image = images.get(model());
  firmware = image?.bytes;
  filename = image?.filename ?? "";
  firmwareOptions();
  resetControls();
  rackInfo();
  state(firmware ? "ready" : "empty");
});
select("firmware-source").addEventListener("change", () => {
  ++generation;
  stopExport();
  useImage(model(), select("firmware-source").value);
  if (phase === "live") void restart();
  else state(firmware ? "ready" : "empty");
});
async function restart() {
  if (phase !== "live") return;
  await shutdown();
  await power();
}
for (const radio of ["mode-single", "mode-split"])
  input(radio).addEventListener("change", () => {
    changeMode();
    void restart();
  });
select("rack").addEventListener("change", () => {
  rackInfo();
  void restart();
});
select("midi-channel").innerHTML += Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("");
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
for (const layer of layers) {
  select(`program${suffix(layer)}`).addEventListener("change", () => applyProgram(layer));
  onKnob(`layer-level${suffix(layer)}`, (value) => {
    if (audio2 && layerGains[layer]) layerGains[layer].gain.setTargetAtTime(db(value), audio2.currentTime, 0.01);
  });
  envelope(layer).addEventListener("envelope-change", (event) => {
    const { params, handle } = event.detail;
    const stages2 = { attack: ["attack"], decay: ["decay", "sustain"], release: ["release"] }[handle ?? ""];
    if (!stages2 || !live) return;
    const of = model();
    for (const stage of stages2) {
      const value = stage === "sustain" ? Math.round(params.sustain * 127) : parameter(of, stage, params[stage]);
      if (value === amp[layer][stage]) continue;
      amp[layer][stage] = value;
      send(ampEdit(of, stage, value), layer, of);
    }
  });
}
onKnob("modulation", (value) => send(Uint8Array.of(176, 1, Math.round(value))));
onKnob("gain", () => {
  if (audio2 && volume) volume.gain.setTargetAtTime(masterGain(), audio2.currentTime, 0.01);
});
onKnob("split", () => {
  if (split()) centerKeyboard();
  layerControls();
  rackInfo();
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
  if (event.ctrlKey || event.altKey || event.metaKey || target?.matches("input,select,textarea,[contenteditable=true],[role=slider]"))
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
function stepRow(id, notes) {
  const sounding = notes.filter(Boolean), low = Math.min(...sounding), span = Math.max(1, Math.max(...sounding) - low);
  morph2(
    el(id),
    notes.map(
      (note, index) => `<span class="step" title="Step ${index + 1} \xB7 ${note ? noteName(note) : "Rest"}"><i></i></span>`
    ).join("")
  );
  notes.forEach(
    (note, index) => el(id).children[index].style.setProperty(
      "--level",
      note ? `${30 + (note - low) / span * 70}%` : "0%"
    )
  );
}
for (const s of songs) select("song").append(new Option(s.title, s.id));
select("song").addEventListener("change", () => chooseSong(select("song").value));
select("best-of-take").addEventListener("change", showTake);
chooseSong(songs[0].id);
if (split()) centerKeyboard();
else renderKeyboard();
state("empty");
void loadFreeFirmware();
void loadBestOf();
