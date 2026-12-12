import { fromInput } from '../../../demo/midi.ts';
import { PERFORM, REMOTE } from '../../../src/jl8000/protocol.ts';

/**
 * A channel message from an external keyboard, routed like the JL8000's own keyboard: notes, controllers, bend
 * and aftertouch to the Remote Control channel, program changes to the Performance Control channel (they select
 * performances). `channel` 0 listens to every channel (omni). System messages give null (demo/midi.ts).
 * VERIFIED: site.test.ts routes each message type; browser_check.py plays note 64 from a stand-in input on channel 3.
 */
export function route(data: ArrayLike<number>, channel: number): Uint8Array | null {
  const bytes = fromInput(data, channel);
  if (!bytes) return null;
  bytes[0] = bytes[0]! | ((bytes[0]! & 0xf0) === 0xc0 ? PERFORM : REMOTE);
  return bytes;
}
