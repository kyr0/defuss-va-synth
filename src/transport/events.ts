export interface ScheduledMidi { frame: number; bytes: Uint8Array }
export interface TimedMidi { time: number; bytes: Uint8Array }

/** Round nonnegative seconds to the nearest output frame; exact half frames round forward. */
export function secondsToFrames(events: readonly TimedMidi[], sampleRate: number, contextOffset = 0): ScheduledMidi[] {
  return events.map(({time,bytes}) => {
    const absolute = Math.round(time * sampleRate);
    if (!Number.isFinite(time) || time < 0 || !Number.isSafeInteger(absolute)) throw new RangeError('Invalid event time');
    return {frame: Math.max(0, absolute - contextOffset), bytes};
  });
}
interface Entry extends ScheduledMidi { order: number }
const before = (a: Entry, b: Entry) => a.frame < b.frame || (a.frame === b.frame && a.order < b.order);
const channelLength = (status: number) => (status & 0xe0) === 0xc0 ? 2 : 3;

function checkPacket(bytes: Uint8Array): void {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new RangeError('Expected a complete MIDI packet');
  const status = bytes[0]!;
  if (status === 0xf0) {
    if (bytes.length < 2 || bytes[bytes.length - 1] !== 0xf7) throw new RangeError('Unterminated SysEx');
  } else if (status < 0x80 || status >= 0xf0 || bytes.length !== channelLength(status)) {
    throw new RangeError('Expected a complete channel-voice message or SysEx');
  }
  const end = bytes.length - (status === 0xf0 ? 1 : 0);
  for (let i=1; i<end; i++) if (bytes[i]! >= 0x80) throw new RangeError('Status byte inside MIDI data');
}

/** Stable bounded heap. Validation and byte ownership are settled at submission. */
export class FrameQueue {
  private heap: Entry[] = [];
  private sequence = 0;
  queuedBytes = 0;
  lateEvents = 0;
  droppedBatches = 0;
  constructor(readonly capacity = 8192, readonly byteCapacity = 1024 * 1024) {}
  get size(): number { return this.heap.length; }
  get nextFrame(): number { return this.heap[0]?.frame ?? Infinity; }

  schedule(batch: readonly ScheduledMidi[]): void {
    let total = this.queuedBytes;
    try {
      if (!Array.isArray(batch) || this.size + batch.length > this.capacity) throw new RangeError('MIDI event queue full');
      for (const {frame, bytes} of batch) {
        if (!Number.isSafeInteger(frame) || frame < 0) throw new RangeError('Invalid event frame');
        if (total + bytes.length > this.byteCapacity) throw new RangeError('MIDI byte queue full');
        checkPacket(bytes);
        total += bytes.length;
      }
    } catch (error) { this.droppedBatches++; throw error; }
    for (const event of batch) {
      const entry: Entry = {frame: event.frame, bytes: Uint8Array.from(event.bytes), order: this.sequence++};
      let at = this.heap.length;
      while (at > 0) {
        const parent = (at - 1) >>> 1;
        if (!before(entry, this.heap[parent]!)) break;
        this.heap[at] = this.heap[parent]!;
        at = parent;
      }
      this.heap[at] = entry;
    }
    this.queuedBytes = total;
  }

  takeDue(frame: number): Uint8Array | undefined {
    const first = this.heap[0];
    if (!first || first.frame > frame) return undefined;
    if (first.frame < frame) this.lateEvents++;
    this.queuedBytes -= first.bytes.length;
    const tail = this.heap.pop()!;
    if (this.heap.length) {
      let at = 0;
      while (at * 2 + 1 < this.size) {
        let child = at * 2 + 1;
        if (child + 1 < this.size && before(this.heap[child+1]!, this.heap[child]!)) child++;
        if (!before(this.heap[child]!, tail)) break;
        this.heap[at] = this.heap[child]!;
        at = child;
      }
      this.heap[at] = tail;
    } else this.sequence = 0;
    return first.bytes;
  }
  clear(): void { this.heap.length = 0; this.queuedBytes = this.sequence = 0; }
}

/** Raw channel-voice or SysEx stream. A packet takes the timestamp of its final byte. */
export class MidiStream {
  private running = 0;
  private pending: number[] = [];
  constructor(private readonly maxBytes = 1024 * 1024) {}
  reset(): void { this.running = 0; this.pending = []; }
  push(bytes: Uint8Array, frame: number, queue: FrameQueue): void {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > this.maxBytes) throw new RangeError('Invalid MIDI stream size');
    let running = this.running;
    let pending = this.pending.slice();
    const batch: ScheduledMidi[] = [];
    for (const byte of bytes) {
      if (pending[0] === 0xf0) {
        if (byte >= 0x80 && byte !== 0xf7) throw new RangeError('Unexpected status inside SysEx');
        if (pending.length >= this.maxBytes) throw new RangeError('SysEx too long');
        pending.push(byte);
        if (byte !== 0xf7) continue;
      } else if (byte >= 0x80) {
        if (byte > 0xf0) throw new RangeError('Unsupported system MIDI status');
        pending = [byte];
        running = byte === 0xf0 ? 0 : byte;
        continue;
      } else {
        if (!pending.length) {
          if (!running) throw new RangeError('MIDI data without running status');
          pending = [running];
        }
        pending.push(byte);
        if (pending.length !== channelLength(pending[0]!)) continue;
      }
      if (batch.length + queue.size >= queue.capacity) throw new RangeError('MIDI event queue full');
      batch.push({frame, bytes: Uint8Array.from(pending)});
      pending = [];
    }
    queue.schedule(batch);
    this.running = running;
    this.pending = pending;
  }
}
