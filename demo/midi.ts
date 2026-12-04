// VERIFIED: (demo/browser_check.py drives a stand-in input on channel 2) external MIDI is rewritten to channel 1
// instead of setting each instrument's receive channel, which would need a different SysEx per model; the program
// changes, edits and notes the page sends already use channel 1.

/**
 * A channel message from an external MIDI input, moved to channel 1 (the channel the instruments receive on).
 * `channel` 0 takes every channel (omni), 1-16 only that one. System messages (SysEx, clock, active sensing)
 * and incomplete messages give null.
 */
export function fromInput(data: ArrayLike<number>, channel: number): Uint8Array | null {
  const status = data[0];
  if (status === undefined || status < 0x80 || status >= 0xf0) return null;
  if (channel && (status & 0x0f) !== channel - 1) return null;
  const type = status & 0xf0;
  const length = type === 0xc0 || type === 0xd0 ? 2 : 3;
  if (data.length < length) return null;
  const bytes = Uint8Array.of(type, data[1]!, data[2] ?? 0).subarray(0, length);
  if (bytes[1]! > 0x7f || (length === 3 && bytes[2]! > 0x7f)) return null;
  // A note-on with velocity 0 is a note-off (MIDI 1.0 running-status convention).
  if (type === 0x90 && bytes[2] === 0) return Uint8Array.of(0x80, bytes[1]!, 0);
  return bytes;
}

/** The split layer a key plays: 0 below the split point (bass), 1 from it upward. */
export const layerOf = (note: number, split: number): 0 | 1 => (note < split ? 0 : 1);
