/**
 * Live audio: one VaSynth per power cycle; lamps and run state come from a status request every 75 ms. Why polling
 * rather than a pushed status: the device answers status only on request (src/la303/device.ts), which bounds the
 * MIDI-out traffic. VERIFIED: browser_check.py waits on lamps and run state read this way.
 */
import {
  VaSynth, decodeLa303Memory, decodeLa303Status, la303Command, la303Key, la303Memory, la303Patch,
  la303Pattern, type La303Status, type ScheduledMidi,
} from '../../../src/index.ts';
import type { Sound } from './state.ts';
import { WHITE } from './panel.tsx';

export const assetBase = new URL('./lib/', document.baseURI);
type Boot = Sound & {mode:number; track:number; section:number; slot:number; external:boolean; ram?:Uint8Array; firmware?:Uint8Array};
type Events = {status(s: La303Status, fresh: boolean): void; error(e: unknown): void; failed(e: unknown): void};

/** One producer per power cycle. RAM replies share the instrument's existing MIDI-out port. */
export function createAudio(events: Events) {
  let synth: VaSynth | undefined, context: AudioContext | undefined, poll: number | undefined;
  let memoryRequest: {epoch:number; promise:Promise<Uint8Array>; resolve:(ram:Uint8Array)=>void; reject:(e:Error)=>void} | undefined;
  let timer: number | undefined;
  // Status replies come back in request order. A reply to a request sent before the page set the run state reflects
  // the old state; fence() marks those replies as stale so they cannot undo a quick Run/Stop.
  let requested = 0, received = 0, fenced = 0;
  function requestStatus() { if (synth) { requested++; send(la303Command('status')); } }
  function receive(stream: Uint8Array) {
    for (let at = 0; at < stream.length;) {
      const start = stream.indexOf(0xf0, at);
      if (start < 0) break;
      const end = stream.indexOf(0xf7, start + 1);
      if (end < 0) break;
      const packet = stream.subarray(start, end + 1), status = decodeLa303Status(packet);
      if (status) events.status(status, ++received > fenced);
      else {
        const ram = decodeLa303Memory(packet);
        if (ram && memoryRequest) { clearTimeout(timer); memoryRequest.resolve(ram); memoryRequest = undefined; }
      }
      at = end + 1;
    }
  }
  function send(packet: Uint8Array) {
    if (synth) void synth.send(packet).catch(events.error);
  }
  async function powerOn(b: Boot) {
    context = new AudioContext({latencyHint:'interactive'});
    await context.resume();
    const packets = [...la303Patch(b.patch), la303Command('tempo', b.bpm), la303Command('track', b.track),
      la303Command('mode', 2), la303Command('sync', Number(b.external))];
    if (b.ram) packets.push(la303Memory(b.ram));
    // The full battery image already includes editor writes. Re-encoding the displayed pattern here
    // would overwrite original bytes after its END marker, or the flags under silent steps.
    else packets.push(la303Pattern(Math.floor(b.track / 2), b.section, b.slot, b.steps, b.triplet));
    const initialEvents: ScheduledMidi[] = packets.map(bytes => ({frame:0, bytes}));
    let cursor = 0;
    for (const key of [b.section ? 16 : -1, b.slot ? WHITE[b.slot]! : -1]) {
      if (key < 0) continue;
      cursor += 65; initialEvents.push({frame:Math.round(context.sampleRate * cursor / 1000), bytes:la303Key(key, true)});
      cursor += 65; initialEvents.push({frame:Math.round(context.sampleRate * cursor / 1000), bytes:la303Key(key, false)});
    }
    initialEvents.push({frame:Math.round(context.sampleRate * (cursor ? cursor + 50 : 0) / 1000), bytes:la303Command('mode', b.mode)});
    synth = await VaSynth.open({model:'la303', context, assetBase, latencyFrames:1024, firmware:b.firmware, initialEvents});
    synth.onmidiout = receive; synth.output.connect(context.destination);
    poll = window.setInterval(() => {
      // A failed render worker plays nothing more: release it so the page shows audio off and can power on again.
      if (synth?.failure) { const failure = synth.failure; void close().finally(() => events.failed(failure)); }
      else requestStatus();
    }, 75);
    requestStatus();
  }
  function readMemory(epoch: number): Promise<Uint8Array> {
    const source = synth;
    if (!source) return Promise.reject(new Error('Switch audio on to read controller memory.'));
    if (memoryRequest) {
      if (epoch === memoryRequest.epoch) return memoryRequest.promise;
      // A newer edit may have reached the board after the in-flight capture. Its caller needs a fresh reply.
      return memoryRequest.promise.then(() => {
        if (source !== synth) throw new Error('Audio closed.');
        return readMemory(epoch);
      });
    }
    let finish!: (ram: Uint8Array) => void, fail!: (e: Error) => void;
    const promise = new Promise<Uint8Array>((resolve, reject) => {finish = resolve; fail = reject;});
    const pending = {epoch, promise, resolve:finish, reject:fail}; memoryRequest = pending;
    timer = window.setTimeout(() => {
      if (memoryRequest === pending) { memoryRequest = undefined; pending.reject(new Error('Controller memory read timed out.')); }
    }, 2500);
    void source.send(la303Command('readMemory')).catch(e => {
      if (memoryRequest === pending) { memoryRequest = undefined; clearTimeout(timer); pending.reject(e); }
    });
    return pending.promise;
  }
  async function close() {
    clearInterval(poll); clearTimeout(timer);
    memoryRequest?.reject(new Error('Audio closed.')); memoryRequest = undefined;
    const instance = synth, ctx = context; synth = undefined; context = undefined; requested = received = fenced = 0;
    if (instance) { instance.onmidiout = undefined; await instance.close(); }
    if (ctx && ctx.state !== 'closed') await ctx.close();
  }
  return {powerOn, send, close, readMemory, fence() { fenced = requested; }, get live() {return !!synth;}};
}
