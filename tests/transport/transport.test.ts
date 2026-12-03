import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { FrameQueue, MidiStream, secondsToFrames } from '../../src/transport/events.ts';
import { AudioPipe, allocatePipe, CTRL } from '../../src/transport/pipe.ts';

const on = (key: number) => new Uint8Array([0x90, key, 100]);

test('absolute-frame queue preserves ties, ownership, late delivery and atomic rejection', () => {
  const queue = new FrameQueue(3, 10);
  const first = on(60);
  queue.schedule([{frame: 129, bytes: first}, {frame: 1, bytes: on(62)}]);
  first[1] = 77;
  assert.throws(() => queue.schedule([{frame: 0, bytes: on(64)}, {frame: 1, bytes: on(66)}]));
  assert.equal(queue.size, 2);
  queue.schedule([{frame: 129, bytes: on(61)}]);
  assert.deepEqual([...queue.takeDue(2)!], [0x90,62,100]);
  assert.equal(queue.lateEvents, 1);
  assert.equal(queue.takeDue(128), undefined);
  assert.deepEqual([...queue.takeDue(129)!], [0x90,60,100]);
  assert.deepEqual([...queue.takeDue(129)!], [0x90,61,100]);
  assert.equal(queue.queuedBytes, 0);
  assert.equal(queue.nextFrame, Infinity);
  queue.schedule([{frame: 0x100000001, bytes: on(59)}]);
  assert.equal(queue.nextFrame, 0x100000001);
  queue.clear();
  assert.equal(queue.size, 0);
});

test('invalid batches, SysEx framing and running-status carry', () => {
  const queue = new FrameQueue(5, 10);
  for (const bytes of [[0x90,128,0],[0xf0,4],[],[0xc0,5,7],[0xf0,0x90,0xf7]]) {
    assert.throws(() => queue.schedule([{frame: 2,bytes:on(60)},{frame:2, bytes:Uint8Array.from(bytes)}]));
    assert.equal(queue.size, 0);
  }
  const stream = new MidiStream(10);
  stream.push(Uint8Array.from([0x90,60]), 7, queue);
  stream.push(Uint8Array.from([100,61,99,0xf0,65]), 8, queue);
  stream.push(Uint8Array.from([1,0xf7]), 9, queue);
  assert.deepEqual([...queue.takeDue(8)!], [0x90,60,100]);
  assert.deepEqual([...queue.takeDue(8)!], [0x90,61,99]);
  assert.deepEqual([...queue.takeDue(9)!], [0xf0,65,1,0xf7]);
  assert.throws(() => stream.push(Uint8Array.from([65,1]), 10, queue));
});

test('ringbuf.js stereo preserves channel pairs across wrap; underflow zeroes only missing tail', () => {
  const pipe = allocatePipe(7);
  const writer = new AudioPipe(pipe), reader = new AudioPipe(pipe);
  const push = (start:number,n:number) => writer.write(Float32Array.from({length:n},(_,i)=>start+i), Float32Array.from({length:n},(_,i)=>-start-i), n);
  push(1,6);
  const l = new Float32Array(5), r = new Float32Array(5);
  assert.equal(reader.read(l,r),5);
  assert.equal(Atomics.load(reader.control,CTRL.lowWater),1);
  assert.deepEqual([...l],[1,2,3,4,5]);
  push(7,4);
  assert.equal(reader.read(l,r),5);
  assert.deepEqual([...r],[-6,-7,-8,-9,-10]);
  push(11,2);
  assert.equal(reader.read(l,r),2);
  assert.deepEqual([...l],[11,12,0,0,0]);
  assert.equal(reader.availableFrames,0);
  assert.equal(Atomics.load(reader.control,CTRL.lowWater),0);
});

test('ring statistics bound timer percentiles and preserve playback frames above uint32', () => {
  const pipe=new AudioPipe(allocatePipe(256));
  for(let i=0;i<99;i++) pipe.recordMicros('producer',71);
  pipe.recordMicros('producer',5200);
  assert.deepEqual(pipe.timing('producer'), {samples:100,p99UpperUs:80,maxUs:5200});
  assert.deepEqual(pipe.timing('worklet'), {samples:0,p99UpperUs:0,maxUs:0});
  assert.equal(pipe.contextFrameOffset,undefined);
  pipe.publishPlayback(2**32+211, 2**32+91);
  assert.equal(pipe.contextFrameOffset,2**32+91);
  assert.equal(pipe.outputFrames,2**32+211);
});

test('timed events round half frames forward and anchor absolute timestamps to consumed audio', () => {
  const convert = (times:number[], offset=0) => secondsToFrames(times.map(time=>({time,bytes:on(60)})),48000,offset).map(e=>e.frame);
  assert.deepEqual(convert([0,.5/48000,1.49/48000,1.5/48000,11]),[0,1,1,2,528000]);
  assert.deepEqual(convert([1, 21, 21.125], 21*48000), [0,0,6000]);
  // One silent worklet quantum shifts targets submitted afterwards by exactly 128 frames.
  assert.deepEqual(convert([21.125], 21*48000+128), [5872]);
  assert.deepEqual(convert([2**32 / 48000]), [2**32]);
  for (const time of [NaN,Infinity,-.00001,Number.MAX_SAFE_INTEGER]) assert.throws(()=>convert([time]));
});
